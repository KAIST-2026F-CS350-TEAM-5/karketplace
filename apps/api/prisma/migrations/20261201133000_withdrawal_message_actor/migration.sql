-- Withdrawals are initiated by the proposer. Match the canceled arrangement's
-- decision time to its system notice to recover existing actors.
UPDATE "Message" AS m
SET "actorId" = (
  SELECT a."proposedById"
  FROM "ExchangeArrangement" a
  JOIN "Transaction" t ON t.id = a."transactionId"
  JOIN "User" u ON u.id = a."proposedById"
  WHERE t."conversationId" = m."conversationId"
    AND a.status = 'CANCELED'
    AND a."decidedAt" <= m."createdAt"
    AND m."createdAt" - a."decidedAt" < INTERVAL '10 seconds'
    AND m.body = u."displayName" || ' withdrew their proposal.'
  ORDER BY a."decidedAt" DESC, a.id DESC
  LIMIT 1
)
WHERE m."senderId" IS NULL AND m."actorId" IS NULL AND m.body LIKE '% withdrew their proposal.';
