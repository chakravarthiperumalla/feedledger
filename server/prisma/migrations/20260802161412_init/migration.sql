-- CreateTable
CREATE TABLE "Customer" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "nameTe" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "pageNumber" INTEGER NOT NULL,
    "sectionTe" TEXT NOT NULL,
    "sectionEn" TEXT NOT NULL,
    "mobile" TEXT,
    "village" TEXT,
    "mandal" TEXT,
    "district" TEXT,
    "gstin" TEXT,
    "notes" TEXT,
    "openingBalance" INTEGER NOT NULL DEFAULT 0,
    "openingBalanceDate" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "currentBalance" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "FeedProduct" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "company" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "bagWeightKg" INTEGER NOT NULL,
    "lastRate" INTEGER NOT NULL DEFAULT 0,
    "rateBasis" TEXT NOT NULL DEFAULT 'PER_BAG',
    "active" BOOLEAN NOT NULL DEFAULT true
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "customerId" INTEGER NOT NULL,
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
    CONSTRAINT "LedgerEntry_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LedgerEntry_productId_fkey" FOREIGN KEY ("productId") REFERENCES "FeedProduct" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Counter" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" INTEGER NOT NULL DEFAULT 0
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "Customer_pageNumber_key" ON "Customer"("pageNumber");

-- CreateIndex
CREATE INDEX "Customer_sectionTe_idx" ON "Customer"("sectionTe");

-- CreateIndex
CREATE INDEX "Customer_sectionEn_idx" ON "Customer"("sectionEn");

-- CreateIndex
CREATE INDEX "Customer_nameTe_idx" ON "Customer"("nameTe");

-- CreateIndex
CREATE INDEX "Customer_nameEn_idx" ON "Customer"("nameEn");

-- CreateIndex
CREATE INDEX "Customer_mobile_idx" ON "Customer"("mobile");

-- CreateIndex
CREATE UNIQUE INDEX "FeedProduct_company_name_size_key" ON "FeedProduct"("company", "name", "size");

-- CreateIndex
CREATE INDEX "LedgerEntry_customerId_date_idx" ON "LedgerEntry"("customerId", "date");

-- CreateIndex
CREATE INDEX "LedgerEntry_date_idx" ON "LedgerEntry"("date");

-- CreateIndex
CREATE INDEX "LedgerEntry_invoiceNo_idx" ON "LedgerEntry"("invoiceNo");
