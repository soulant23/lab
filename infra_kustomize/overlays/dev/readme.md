# Dev - cách chạy

## 1) Chạy local với Minikube (không qua CI/ArgoCD)

```powershell
# init cluster
minikube delete
minikube start --memory=6144 --cpus=4
minikube addons enable ingress
minikube addons enable metrics-server

# build image local
docker build -t auth:local ./auth
docker build -t renewal:local ./renewal

# load image vào minikube
minikube image load auth:local
minikube image load renewal:local

# apply manifests (kustomize overlay dev)
kubectl apply -f infra_kustomize/base/namespace.yaml
kubectl create secret generic mongo-keyfile `
  --from-file=keyfile=.\infra_kustomize\overlays\dev\keyfile `
  -n demo

# dùng image local vừa load (override tag)
cd infra_kustomize/overlays/dev
kustomize edit set image auth=auth:local renewal=renewal:local
kubectl apply -k .
cd ../../..

# init mongo replica set (chạy 1 lần sau khi mongo pods ready)
.\infra_kustomize\scripts\init-mongo.ps1
```

> Lưu ý: overlay dev đang được CI cập nhật tag image (SHA) để ArgoCD deploy.
> Nếu bạn vừa chạy local bằng `kustomize edit set image ...:local`, **đừng commit** thay đổi đó.

## 2) CI/CD +  ArgoCD local
# Cluster
minikube delete
minikube start --memory=6144 --cpus=4
minikube addons enable ingress
minikube addons enable metrics-server

# Cài ArgoCD
kubectl create namespace argocd
kubectl apply -n argocd --server-side --force-conflicts `
  -f https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml
kubectl wait --for=condition=available deployment/argocd-server -n argocd --timeout=180s

# Namespace + secret (không nằm trong Git)
kubectl apply -f infra_kustomize/base/namespace.yaml
kubectl create secret generic mongo-keyfile `
  --from-file=keyfile=.\infra_kustomize\overlays\dev\keyfile -n demo
# nếu GHCR private: tạo thêm secret ghcr-pull

# Giao cho ArgoCD
kubectl apply -f infra_kustomize/argocd/application-dev.yaml

# Theo dõi
kubectl get applications -n argocd
kubectl get pods -n demo -w

# Khi Pod Mongo đã Running
.\scripts\init-mongo.ps1

## 3) CI/CD + ArgoCD (deploy tự động)

Luồng:
1. Push code lên `main` (`auth/**` hoặc `renewal/**`).
2. GitHub Actions build image và push lên GHCR (`ghcr.io/<owner>/auth|renewal:<sha>`).
3. CI chạy `kustomize edit set image` trong `infra_kustomize/overlays/dev` rồi commit `[skip ci]`.
4. ArgoCD detect thay đổi manifest và tự sync vào cluster.

### Cấu hình một lần

```powershell
# 1) Sửa repoURL trong infra_kustomize/argocd/application-dev.yaml
# 2) Apply ArgoCD Application
kubectl apply -f infra_kustomize/argocd/application-dev.yaml
```

### Cấu hình GitHub

- `Settings > Actions > General > Workflow permissions`: bật **Read and write** (để CI commit cập nhật manifest).
- Nếu GHCR package private: tạo `imagePullSecret` trong namespace `demo` và khai báo trong deployment/serviceAccount.

### Kiểm tra

```powershell
kubectl get applications -n argocd
kubectl get pods -n demo -w
kubectl describe application lab-dev -n argocd
```
