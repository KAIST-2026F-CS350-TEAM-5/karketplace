BEGIN;

ALTER TABLE "Message" ADD COLUMN "clientMessageId" UUID;

CREATE UNIQUE INDEX "Message_conversationId_clientMessageId_key"
    ON "Message"("conversationId", "clientMessageId");

COMMIT;
