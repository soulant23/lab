- kubectl create namespace demo
- $bytes = New-Object byte[] 756
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
[Convert]::ToBase64String($bytes) | Set-Content -NoNewline keyfile
kubectl create secret generic mongo-keyfile --from-file=keyfile -n demo

- kubectl apply -f secret.yaml
kubectl apply -f service.yaml
kubectl apply -f statefullset.yaml
kubectl get pods -n demo -w

- kubectl exec -it mongo-0 -n demo -- mongosh -u admin -p changeme --authenticationDatabase admin --eval "rs.initiate({_id:'rs0', members:[{_id:0,host:'mongo-0.mongo.demo.svc.cluster.local:27017'},{_id:1,host:'mongo-1.mongo.demo.svc.cluster.local:27017'},{_id:2,host:'mongo-2.mongo.demo.svc.cluster.local:27017'}]})"

- kubectl exec -it mongo-0 -n demo -- mongosh -u admin -p changeme --authenticationDatabase admin --eval "rs.status().members.map(m => m.name + ' ' + m.stateStr)" 