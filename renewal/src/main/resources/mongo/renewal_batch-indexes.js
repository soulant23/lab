// Chạy tay trên Mongo (không tự động trong app).
// Unique (billingPeriod, msisdn) chống ghi trùng khi T1/pod chạy lại.
db.renewal_batch.createIndex(
  { billingPeriod: 1, msisdn: 1 },
  { unique: true, name: "uq_renewal_batch_period_msisdn" }
);

// T2 claim theo shard + trạng thái.
db.renewal_batch.createIndex(
  { billingPeriod: 1, shard: 1, status: 1 },
  { name: "ix_renewal_batch_claim" }
);
