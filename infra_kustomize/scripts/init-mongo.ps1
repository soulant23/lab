$ErrorActionPreference = "Stop"

Write-Host "Đợi 3 Pod mongo sẵn sàng..."
kubectl wait --for=condition=ready pod -l app=mongo -n demo --timeout=300s

Write-Host "Khởi tạo replica set..."
kubectl exec mongo-0 -n demo -- mongosh -u admin -p changeme --authenticationDatabase admin --quiet --eval "
try { rs.status().ok; print('replica set da ton tai') }
catch (e) {
  rs.initiate({_id:'rs0', members:[
    {_id:0,host:'mongo-0.mongo.demo.svc.cluster.local:27017'},
    {_id:1,host:'mongo-1.mongo.demo.svc.cluster.local:27017'},
    {_id:2,host:'mongo-2.mongo.demo.svc.cluster.local:27017'}]})
}"

Start-Sleep -Seconds 10
kubectl exec mongo-0 -n demo -- mongosh -u admin -p changeme --authenticationDatabase admin --quiet --eval "rs.status().members.map(m => m.name + ' ' + m.stateStr)"