# init env
minikube delete
minikube start --memory=6144 --cpus=4
minikube addons enable ingress
minikube addons enable metrics-server

# load lại image auth, renewal
minikube image load auth
minikube image load renewal

## apply
kubectl apply -f base/namespace.yaml
kubectl create secret generic mongo-keyfile `
  --from-file=keyfile=.\overlays\dev\keyfile `
  -n demo
kubectl apply -k overlays/dev

# run cluster mongo
.\scripts\init-mongo.ps1