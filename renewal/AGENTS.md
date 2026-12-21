# AGENTS.md — Job gia hạn gói hằng tháng

Tài liệu hướng dẫn cho AI agent (và dev mới) khi làm việc trong repo này.
Mục có `TODO` là chỗ cần điền thông tin thật của dự án, agent không được tự đoán.

## 1. Mục tiêu dự án

Job gia hạn gói cước hằng tháng cho thuê bao trả sau, chu kỳ tháng, product đang `active`.
Quy mô tham khảo: ~11 triệu thuê bao active, mỗi kỳ cần xử lý khoảng 2-3 triệu thuê bao

## 2. Luồng nghiệp vụ

**T1 (22:00 ngày cuối tháng) — chuẩn bị và phân tập**
1. Lọc tập thuê bao A trên collection `Product`: `cycleType = month`, `subscriberType = Postpaid`,
   `status = active`, `endDate` = 23:59:59 ngày cuối tháng (BSON Date, lưu UTC). Mỗi thuê bao
   trả sau chỉ có 1 product `active`. (TODO: chốt múi giờ + semantics `endDate` — xem mục 10.)
2. Kiểm tra điều kiện gia hạn (ví dụ thuê bao đang mở OC,  kiểm tra rule của thuê bao).
3. Đạt: gán trạng thái `Pass`, cấp ưu đãi qua **OCS** → tập `PASS_1`. Cấp lỗi → `FAIL_1`.
4. Không đạt: gán `Fail` → `FAIL_1`.
5. Kết quả được lưu vào collecton renewal_batch

**Giữa T1 và T2**
- Nhận và lưu danh sách sự kiện phát sinh: khóa/mở OC, 
  product bị hủy hoặc khôi phục, đổi loại thuê bao, đổi chu kỳ, đổi thời gian kết thúc. -> Cập nhật vào renewal_batch
- Kafka topic: 
  - LOCK_OPEN_OC (khóa/mở OC)
  - PRODUCT_UPDATE (product bị hủy hoặc khôi phục, đổi loại thuê bao, đổi chu kỳ, đổi thời gian kết thúc)

**T2 (00:00 ngày 1) — gia hạn**
- `PASS_1` + danh sách sự kiện → trừ tiền qua **OCC**.
    - Thành công: product cũ → `terminated`, product mới → `active`.
    - Thất bại: thu hồi ưu đãi (OCS), chuyển vào tập Retry.
- `FAIL_1`: thuê bao có sự kiện thì chấm lại điều kiện, nếu `Pass` thì gán ưu đãi và vào luồng trừ tiền;
  không có sự kiện thì vào thẳng Retry.
- Retry cập nhật product: `status = PendingRetryRenewal`, `retryRenewalCount`, `nextActionDate`.
- Sự kiện đến sau 00:00 khi T2 đang chạy thì không tiêu thụ

Luồng nạp tiền có sẵn: khi thuê bao nạp tiền sẽ push gia hạn ngay. (luồng topup là riêng)

- Trạng thái:

PENDING	Đã được T1 đưa vào danh sách xử lý

PASS_1	Đủ điều kiện, OCS provision thành công

FAIL_1	Không đủ điều kiện hoặc OCS provision thất bại

PROCESSING	T2 đang xử lý

COMPLETED	Đã charge và cập nhật Product thành công

RETRY	Xử lý thất bại, chờ retry

EXPIRED	Hết thời gian/chính sách gia hạn

CANCELLED	Không còn đủ điều kiện gia hạn do thay đổi nghiệp vụ

## 3. Hệ thống liên quan

- **MongoDB**: lưu thuê bao, product, trạng thái.
- **Không dùng Redis**: chống xử lý trùng dựa trên phân đoạn theo `msisdn` (mỗi thuê bao
  thuộc đúng một shard) và cập nhật có điều kiện trên Mongo.
- **OCS**: gán/cấp và thu hồi ưu đãi (Sử dụng class OfferClient).
- **OCC**: trừ tiền (Sử dụng class ChargeClient). Không kiểm tra số dư.
- Chạy trên nhiều pod (Kubernetes). Không được giả định có ổ đĩa dùng chung giữa các pod.

## 4. Bất biến bắt buộc (không được vi phạm)

1. **Không trừ tiền hai lần.** Mọi lệnh trừ tiền có idempotency key duy nhất theo (msisdn, code)
   (TODO: chốt key có gồm kỳ thanh toán không — xem mục 10)
2. **Mỗi thuê bao luôn ở đúng một trạng thái bền vững.** Không có thuê bao nào "biến mất".
   Mọi chuyển trạng thái đều được ghi lại.
3. **Nguồn sự thật là DB, không phải RAM.** Phân đoạn/lease chỉ là lớp điều phối,
   có thể hết hạn hoặc mất; quyết định cuối cùng luôn dựa trên trạng thái trong DB.
4. **Kiểm tra lại điều kiện ngay trước khi trừ tiền** (trạng thái hiện tại + danh sách sự kiện),
   vì dữ liệu từ T1 có thể đã cũ sau 2 giờ.
5. **Trừ tiền xong mà cập nhật product lỗi**: chỉ retry bước cập nhật, không trừ lại.
6. **Thu hồi ưu đãi là bước bù trừ**: nếu lỗi phải để lại dấu vết để job đối soát xử lý.
7. **Không nuốt exception** trong luồng xử lý. Việc gửi vào executor phải lấy kết quả
   hoặc có handler ghi log và đánh dấu thất bại.

## 5. Thiết kế mục tiêu

- **Chia phân đoạn** theo `int shard = Math.floorMod(msisdn.hashCode(), N);`
- **Đọc theo phân đoạn**: Mongo không tính được `msisdn.hashCode()`, nên mỗi pod keyset
  toàn bộ tập A rồi lọc `floorMod(hash, N)` tại app (`T1ProductReader`). Hệ quả: đọc lặp N lần;
  muốn tối ưu thì thêm field `shard` vào `Product` và query theo field đó.
- **Load Mongo**: dùng projection, query theo chỉ mục, phân trang theo `_id`
  (không dùng `skip`), đọc theo lô.
- **Nơi bàn giao T1 → T2**: T1 và T2 là hai job khác nhau, có thể chạy trên pod khác nhau,
  nên không dùng file cục bộ. Ưu tiên collection riêng (ví dụ `renewal_batch`) hoặc kho dùng chung.
- **Dòng bàn giao** (`renewal_batch`): `batchId` (pod tạo), `billingPeriod` (`yyyyMM` của kỳ mới),
  `shard`, `msisdn`, `productId`, `code`, `endDate`, `status` (bắt đầu `PENDING`).
  Unique index `(billingPeriod, msisdn)`; index claim `(billingPeriod, shard, status)`
  (script: `src/main/resources/mongo/renewal_batch-indexes.js`).
- **Nhận việc giữa các pod** bằng claim có lease (`findOneAndUpdate` điều kiện trạng thái),
  heartbeat, lease hết hạn thì phân đoạn quay lại hàng chờ. Không dùng Redis: mỗi `msisdn`
  thuộc đúng một phân đoạn, nên mỗi phân đoạn chỉ một pod xử lý.
- **Gọi OCS/OCC**: hai pool và hai rate limiter riêng, tính hạn mức trên tổng tất cả pod,
  có timeout và circuit breaker, hàng đợi giữa các bước có giới hạn.
- **Retry**: phân loại theo `failReason`. Thiếu tiền thì giãn lịch (`nextActionDate`), dựa vào
  sự kiện nạp tiền để gia hạn lại. Lỗi tạm thời thì thử lại sớm có backoff và jitter.


## 6. Quy ước khi viết code

- Tuân theo style hiện có của repo.
- Mọi thao tác ghi vào product/trạng thái phải dùng cập nhật **có điều kiện trạng thái hiện tại**.
- Cập nhật một phần (`$set`), không ghi đè cả document lớn.
- Không tải toàn bộ tập vào bộ nhớ nếu chưa tính kích thước. Xử lý theo lô và giải phóng.
- Không dùng `skip`/offset cho tập lớn. Không đọc từng thuê bao một khi có thể đọc theo lô.
- Thay đổi gọi OCS/OCC phải kèm timeout, idempotency key (khi có) và xử lý lỗi rõ ràng.
- Hai luồng (job và nạp tiền) dùng chung **một đoạn code gia hạn**, không viết hai bản.
- Log có `batchId`, `msisdn`, `code`, trạng thái trước/sau. **Không log dữ liệu nhạy cảm**
  (số dư, thông tin cá nhân) hơn mức cần thiết.

## 7. Quan sát và truy vết

- Đếm số lượng sau từng chặng: tải từ Mongo, tổng dòng T1, đọc vào T2, trừ thành công,
  vào Retry. Số liệu hai chặng liên tiếp không khớp là có thuê bao bị rơi.
- Đo thời gian từng bước: query Mongo, xử lý, ghi, gọi OCS, gọi OCC.

## 8. Kiểm thử

- Test idempotency: gọi trừ tiền hai lần với cùng key chỉ trừ một lần.
- Test chạy lại sau lỗi giữa lô (pod chết) không làm trùng hoặc mất thuê bao.
- Test tranh chấp giữa luồng nạp tiền và job với cùng một thuê bao.
- Test timeout OCC: trạng thái không rõ phải được xử lý bằng truy vấn lại, không đoán.
- Test với dữ liệu có quy mô gần thật khi đo hiệu năng (TODO: môi trường nào).

## 9. Việc agent KHÔNG được tự ý làm

- Đổi định dạng dữ liệu hoặc file mà job/hệ thống khác đang đọc, khi chưa xác nhận ai dùng.
- Chạy job hoặc lệnh trừ tiền trên môi trường thật.
- Thêm dữ liệu thật, thông tin thuê bao, hay số liệu nội bộ vào test, tài liệu hoặc commit.
- Bỏ các bước kiểm tra an toàn (idempotency, kiểm tra lại điều kiện) để "chạy nhanh hơn".
- Đoán hạn mức TPS, timeout, hay hành vi của OCS/OCC. Hỏi hoặc để TODO.
- Gộp nhiều thay đổi lớn vào một lần. Mỗi thay đổi nên nhỏ, đo được, có cách rollback.

## 10. Câu hỏi còn mở (cần điền)

- TODO: hạn mức TPS và độ trễ p99 của OCS và OCC? Có API lô không?
    -> ocs và occ không có xử lý theo lô
- TODO: gia hạn có buộc xong đúng 00:00 hay chấp nhận xong trong một khoảng (ví dụ 00:00-00:30)?
   -> 00:00 -> 00:30
- TODO: T1 và T2 chạy trên cùng pod hay khác pod? Hạ tầng bàn giao sẵn có (Mongo, S3/MinIO, PVC)?
    -> Có hể khác pod
- TODO: `endDate` semantics: 23:59:59 ngày cuối kỳ (inclusive) hay 00:00:00 ngày kế tiếp
  (exclusive)? Múi giờ? (Mẫu BSON Date `2026-12-29T17:00:00Z` = 2026-12-30 00:00 +07.)
   -> Ngày cuối cùng của tháng, 23:59:59 theo múi giờ cấu hình (VN: `2026-12-31T16:59:59Z`).
- TODO: idempotency key `(msisdn, code)` có cần thêm kỳ thanh toán? `code` lấy từ field nào của `Product`?
{
  "_id": "01a1ec53-d978-7c0c-b2e8-3b5c0c449b72",
  "href": "/TMFC005/TMF637/v5/product",
  "name": "Gói YOLO35",
  "code": "YOLO35",
  "description": "description",
  "lastUpdate": {
  "$date": "2026-11-17T23:44:41.382Z"
  },
  "isBundle": false,
  "productSerialNumber": "",
  "productPrice": [
  {
  "price": {
  "taxRate": 10,
  "taxIncludedAmount": {
  "unit": "VND",
  "value": 100
  },
  "dutyFreeAmount": {
  "unit": "VND",
  "value": 90.9
  }
  }
  }
  ],
  "startDate": {
  "$date": "2026-09-30T17:00:00.000Z"
  },
  "endDate": {
  "$date": "2026-12-29T17:00:00.000Z"
  },
  "status": "terminated",
  "msisdn": "84979412345",
  "productType": 0,
  "cycleType": "day",
  "accumulateQuantity": 0,
  "isExtendable": false,
  "retryRenewalCount": 3,
  "periodType": 0,
  "subscriberType": "Postpaid",
  "quantity": 1,
  "freeQuantity": 0,
  "originalQuantity": 1,
  "sourceOrder": "CutOver",
  "sourceChannel": "888",
  "cloneProductId": "01a1ec53-dac0-7493-80fc-34b60d32b56b",
  "readyForJobRenewal": 1,
  "freeSubscriberFee": false,
  "usedPoolOfferId": "81210",
  "usedPoolGroupId": "ODA_BIG_OCS,ODA_MYTV",
  "atType": "Product",
  "atBaseType": "",
  "atSchemaLocation": "",
  "atReferredType": "",
  "_class": "oda.sid.tmf.model.product.Product"
  }
- TODO: "thuê bao đang mở OC" là field/collection nào, giá trị nào tính là "mở"?
    -> KHi kafka bắn 1 sự kiện vào topic LOCK_OPEN_OC và open , lấy active=
  - TODO: "rule của thuê bao" gồm những rule nào, lấy từ đâu?
    -> Tạo 1 client kiểm tra rule làm sau truyền vào msisdn và code
- TODO: danh sách `failReason` cho T1/T2?
    -> Tạm bước 1 đã
- TODO: T1 đọc theo phân đoạn thế nào khi `floorMod(msisdn.hashCode(), N)` không query trực tiếp
  được trên Mongo (thêm field `shard`, hay quét rồi ghi `shard` lúc bàn giao)? `N` cố định hay theo số pod?
    -> Dùng truy vấn theo kiểu mod/5 và tạm bh có định là  5 pod
- TODO: ai tạo `batchId`, format, và chống trùng khi T1 chạy lại (unique index + upsert)?
    ->  batchId do từng pod tạo, T1 không chạy lại
- TODO: có thời gian ân hạn (grace period) cho thuê bao thiếu tiền không?
    -> Không     