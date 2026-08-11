-- CreateTable
CREATE TABLE "Supplier" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "mobile" TEXT,
    "address" TEXT,
    "gstin" TEXT,
    "notes" TEXT,
    "openingBalance" INTEGER NOT NULL DEFAULT 0,
    "currentBalance" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PurchaseEntry" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "supplierId" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "invoiceNo" TEXT,
    "productId" INTEGER,
    "bags" INTEGER,
    "weightKg" INTEGER,
    "rate" INTEGER,
    "amount" INTEGER NOT NULL,
    "debit" INTEGER NOT NULL DEFAULT 0,
    "credit" INTEGER NOT NULL DEFAULT 0,
    "paymentMode" TEXT,
    "remarks" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" DATETIME,
    "reversalOfId" INTEGER,
    CONSTRAINT "PurchaseEntry_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PurchaseEntry_productId_fkey" FOREIGN KEY ("productId") REFERENCES "FeedProduct" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_FeedProduct" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "company" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "bagWeightKg" INTEGER NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'BAG',
    "productCode" TEXT,
    "currentStock" INTEGER NOT NULL DEFAULT 0,
    "minimumStock" INTEGER NOT NULL DEFAULT 0,
    "rateBasis" TEXT NOT NULL DEFAULT 'PER_BAG',
    "active" BOOLEAN NOT NULL DEFAULT true
);
INSERT INTO "new_FeedProduct" ("active", "bagWeightKg", "company", "id", "name", "rateBasis", "size") SELECT "active", "bagWeightKg", "company", "id", "name", "rateBasis", "size" FROM "FeedProduct";
DROP TABLE "FeedProduct";
ALTER TABLE "new_FeedProduct" RENAME TO "FeedProduct";
CREATE UNIQUE INDEX "FeedProduct_productCode_key" ON "FeedProduct"("productCode");
CREATE UNIQUE INDEX "FeedProduct_company_name_size_key" ON "FeedProduct"("company", "name", "size");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "Supplier_name_idx" ON "Supplier"("name");

-- CreateIndex
CREATE INDEX "Supplier_mobile_idx" ON "Supplier"("mobile");

-- CreateIndex
CREATE INDEX "PurchaseEntry_supplierId_date_idx" ON "PurchaseEntry"("supplierId", "date");

-- CreateIndex
CREATE INDEX "PurchaseEntry_date_idx" ON "PurchaseEntry"("date");

-- CreateIndex
CREATE INDEX "PurchaseEntry_invoiceNo_idx" ON "PurchaseEntry"("invoiceNo");

