# Karketplace on k3s

Kustomize manifests for a single-node [k3s](https://k3s.io) server: the stack that
[`compose.yaml`](../../compose.yaml) runs, in the namespace `karketplace`, with the same images,
commands, ports and settings. Compose's health checks are the readiness probes here; liveness
probes restart a container that stops answering.

| compose service | k3s resource                                                 | File                                    |
| --------------- | ------------------------------------------------------------ | --------------------------------------- |
| `postgres`      | StatefulSet, claim `data-postgres-0` (10 Gi)                 | `postgres.yaml`                         |
| `valkey`        | Deployment, claim `valkey-data` (1 Gi)                       | `valkey.yaml`                           |
| `rustfs`        | StatefulSet, claim `data-rustfs-0` (20 Gi)                   | `rustfs.yaml`                           |
| `migrate`       | init container `migrate` of the API pod                      | `api.yaml`                              |
| `api`           | Deployment                                                   | `api.yaml`                              |
| `web`           | Deployment                                                   | `web.yaml`                              |
| `proxy` (Caddy) | Ingress, served by the Traefik that k3s installs             | `ingress.yaml`                          |
| `.env`          | ConfigMap `karketplace-config`, Secret `karketplace-secrets` | `configmap.yaml`, `secret.example.yaml` |

Only the Ingress is reachable from outside; the other services have ClusterIP Services only. Data
lives on `local-path` volumes on the node. Every container runs as its image's non-root user with a
read-only root filesystem and no capabilities. Not covered here: publishing under a path prefix, an
image registry, backups and monitoring.

You need k3s (these files were written for v1.37) with its default Traefik ingress controller and
`local-path` storage class, and Docker or Podman on the k3s host or on a machine with the same CPU
architecture. On the host, `kubectl` is k3s's own and reads `/etc/rancher/k3s/k3s.yaml`, so run it
with `sudo` or copy that file to `~/.kube/config`.

## 1. Build and import the images

From the repository root, build both images and import them into k3s's containerd (built on another
machine: `docker save -o api.tar ...`, copy the file over, `sudo k3s ctr images import api.tar`):

```sh
docker build -f apps/api/Dockerfile -t localhost/karketplace-api:local .   # or: podman build ...
docker build -f apps/web/Dockerfile -t localhost/karketplace-web:local .
docker save localhost/karketplace-api:local | sudo k3s ctr images import -   # or: podman save ...
docker save localhost/karketplace-web:local | sudo k3s ctr images import -
```

The pods never pull these two images (`imagePullPolicy: Never`, like compose's
`pull_policy: never`): a pod whose image was not imported shows `ErrImageNeverPull`.

## 2. Configure

```sh
cp deploy/k3s/secret.example.yaml deploy/k3s/secret.yaml   # git ignores secret.yaml
```

Replace every value in `secret.yaml`; the file says how to generate `JWE_SECRET`, and the API
refuses to start with the placeholder. In `configmap.yaml`, set `APP_ORIGIN` to the exact URL people
type, for example `http://203.0.113.7` or `https://market.example.org`. The web app takes it as its
`ORIGIN`, and it is the only origin the API accepts: if it does not match the browser's address
bar, sign-in and every other change is refused. The other settings mean what they mean in the root
`.env.example`.

**HTTPS.** The manifests serve plain HTTP, as compose does. To serve HTTPS, create the certificate
secret, uncomment `tls` and `host` in `ingress.yaml` (the same host in both), and set `APP_ORIGIN`
to `https://<host>` and `COOKIE_SECURE` to `"true"`:

```sh
kubectl -n karketplace create secret tls karketplace-tls --cert=fullchain.pem --key=privkey.pem
```

Traefik keeps answering plain HTTP on port 80 without redirecting; with `COOKIE_SECURE=true`,
sign-in works only over HTTPS.

**Upload size.** The compose proxy refuses `/api/*` bodies over 12 MB. Traefik sets no body limit
by default, so here the API's own limits are the only ones (listing images are up to 10 MB).
Traefik's entry point `readTimeout` (60 s by default) covers the whole request, so it also bounds a
slow upload. To add the proxy limit, apply this Middleware and reference it from an Ingress that
holds only the `/api` path (the annotation applies to every path of its Ingress, and buffering must
not touch `/ws`):

```yaml
apiVersion: traefik.io/v1alpha1
kind: Middleware
metadata:
  name: api-body-limit
  namespace: karketplace
spec:
  buffering:
    maxRequestBodyBytes: 12000000
# On the Ingress that holds only /api:
#   annotations:
#     traefik.ingress.kubernetes.io/router.middlewares: karketplace-api-body-limit@kubernetescrd
```

**Client addresses.** The API limits sign-up, sign-in, code resends and password resets per client
address, which it reads from the `X-Forwarded-For` header that Traefik sets (`TRUST_PROXY`). Traefik
drops that header when a client sends it and writes the address it saw. Behind k3s's default
ServiceLB that may be an address inside the cluster rather than the client's, and then every client
shares the same limits. k3s's documentation names `externalTrafficPolicy: Local` on the Traefik
Service for keeping client addresses; set it with a HelmChartConfig:

```yaml
apiVersion: helm.cattle.io/v1
kind: HelmChartConfig
metadata:
  name: traefik
  namespace: kube-system
spec:
  valuesContent: |-
    service:
      spec:
        externalTrafficPolicy: Local
```

## 3. Apply and watch

```sh
kubectl apply -k deploy/k3s
kubectl -n karketplace get pods -w                  # Ctrl-C once every pod is Running and READY 1/1
kubectl -n karketplace rollout status deployment/api
kubectl -n karketplace logs deploy/api -c migrate   # what the migration step did
curl -i <APP_ORIGIN>/api/v1/health                  # the API and its services, through the Ingress
```

Then open `APP_ORIGIN` in a browser. The Ingress sends `/api/*` and `/ws` to the API and
everything else to the web app, like the compose proxy, with two differences: any path that merely
starts with `/api` or `/ws` goes to the API too, and responses are not compressed. While the API
pod is not ready (it is ready only when PostgreSQL, Valkey and RustFS all answer), the Ingress has
no API endpoint, and Traefik as k3s configures it answers `/api` and `/ws` with 503 itself. The
API's own report is then here:

```sh
kubectl -n karketplace exec deploy/api -c api -- node -e \
  "fetch('http://127.0.0.1:3001/api/v1/health').then(async (r) => console.log(r.status, await r.text()))"
```

For a shared origin that serves the app under `/karketplace`, use the [prefix overlay](../k3s-prefix/README.md).

**Migrations.** The API pod's init container `migrate` runs `prisma migrate deploy` from the API
image before the API starts, so the API never serves an unmigrated schema and `kubectl apply -k`
alone orders it. It runs on every API pod start (a no-op when the schema is current). Until
PostgreSQL accepts connections the pod shows `Init:Error` or `Init:CrashLoopBackOff` and retries by
itself. During a rolling update the old pod keeps serving while the new pod migrates, so migrations
must stay backward compatible, as with compose.

After editing `configmap.yaml` or `secret.yaml`, apply again and restart the pods that read them:
`kubectl -n karketplace rollout restart deployment/api deployment/web`.

## 4. Accounts

For a shared evaluation link, set `PUBLIC_EVALUATION_SIGNUP: 'true'` in the ConfigMap and restart
the API and web deployments. Evaluators enter their KAIST address and chosen password, then enter
the verification code shown on the confirmation screen. They sign in with the same address and
password. The code activates a separate student identity for evaluation. "Forgot password" shows
such an identity's reset code on screen as well; an address with an ordinary account still gets
its reset code by email only.

Students sign up in the web app with a `.kaist.ac.kr` address. With `EMAIL_SENDER=log` the API
prints every email, including the verification and password reset codes, to its log (newest last):

```sh
kubectl -n karketplace logs deploy/api -c api | grep -A4 '\[Email\]'
```

To make a verified account an administrator:

```sh
kubectl -n karketplace exec deploy/api -c api -- npm run admin:grant -- <email>
```

## 5. Roll out a new build

Build and import both images under a new tag (for example the short commit hash), point both
`newTag` entries in `kustomization.yaml` at it and apply. The new API pod migrates and becomes
ready before the old one stops.

```sh
TAG=$(git rev-parse --short HEAD)   # build and import as in step 1, with :$TAG instead of :local
sed -i "s/newTag: .*/newTag: $TAG/" deploy/k3s/kustomization.yaml
kubectl apply -k deploy/k3s
kubectl -n karketplace rollout status deployment/api
kubectl -n karketplace rollout status deployment/web
```

Re-importing under the same tag restarts nothing; follow it with
`kubectl -n karketplace rollout restart deployment/api deployment/web`.

## 6. Stop and tear down

- Stop and keep the data: `kubectl -n karketplace scale deployment,statefulset --all --replicas=0`;
  scale back to `--replicas=1` to start again.
- Delete everything, data included: `kubectl delete -k deploy/k3s`. This deletes the namespace and
  with it every claim.

`local-path` volumes have the reclaim policy `Delete`: deleting a claim (`data-postgres-0`,
`data-rustfs-0`, `valkey-data`) or the namespace deletes its directory under
`/var/lib/rancher/k3s/storage/`, and with it the database or the uploaded images. To keep a volume
even then, set its PersistentVolume (the VOLUME column of `kubectl -n karketplace get pvc`) to
`Retain`:

```sh
kubectl patch pv <pv-name> -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'
```
