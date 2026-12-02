ALTER TABLE "Message" ADD COLUMN "actorId" UUID;

-- Recover the proposer for historical meeting notices from the arrangement created in
-- the same transaction. Other system events remain unattributed.
UPDATE "Message" AS m
SET "actorId" = (
  SELECT a."proposedById"
  FROM "ExchangeArrangement" a
  JOIN "Transaction" t ON t.id = a."transactionId"
  JOIN "User" u ON u.id = a."proposedById"
  WHERE t."conversationId" = m."conversationId"
    AND a."createdAt" <= m."createdAt"
    AND m."createdAt" - a."createdAt" < INTERVAL '10 seconds'
    AND m.body IN (u."displayName" || ' proposed a meeting time.', u."displayName" || ' proposed a change to the meeting.')
  ORDER BY a."createdAt" DESC, a.id DESC
  LIMIT 1
)
WHERE m."senderId" IS NULL AND (m.body LIKE '% proposed a meeting time.' OR m.body LIKE '% proposed a change to the meeting.');
