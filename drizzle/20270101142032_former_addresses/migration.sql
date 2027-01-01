CREATE TABLE "former_addresses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7(),
	"source" text NOT NULL,
	"from" text NOT NULL,
	"to" jsonb NOT NULL,
	CONSTRAINT "former_addresses_taken" UNIQUE("source","from","to")
);
