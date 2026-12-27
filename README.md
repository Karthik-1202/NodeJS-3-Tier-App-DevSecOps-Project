<<<<<<< HEAD
# User Directory: QA environment

A three-tier user management app, deployed to a local Kubernetes cluster by an automated DevSecOps pipeline.

> **This README covers the `QA` branch only.** Every push here is scanned, built, published to Docker Hub and deployed to minikube on a Windows PC.

**Karthik S**, Cloud and DevOps Engineer:
[Portfolio](https://karthik-1202.github.io/karthik-Portfolio/) |
[LinkedIn](https://www.linkedin.com/in/karthik-s-7bab421b0/) |
[GitHub](https://github.com/Karthik-1202) |
[Credly](https://www.credly.com/users/karthik-s.1202/badges/credly)

**Base project:** the sample app and starting pipeline came from [3-Tier-User-Platform-Project](https://github.com/jaiswaladi246/3-Tier-User-Platform-Project). I rebuilt the interface, fixed the MySQL login, added MySQL on Kubernetes, and adapted the pipeline to deploy to minikube through a self-hosted runner.

## Contents

1. [Architecture](#1-architecture)
2. [Pipeline](#2-pipeline)
3. [Credentials at a glance](#3-credentials-at-a-glance)
4. [Install the tools](#4-install-the-tools)
5. [Set up Docker Desktop](#5-set-up-docker-desktop)
6. [Create the Docker Hub tokens](#6-create-the-docker-hub-tokens)
7. [Set up minikube](#7-set-up-minikube)
8. [Create the Kubernetes secrets](#8-create-the-kubernetes-secrets)
9. [Configure GitHub Actions](#9-configure-github-actions)
10. [Set up the self-hosted runner](#10-set-up-the-self-hosted-runner)
11. [Run the pipeline](#11-run-the-pipeline)
12. [Verify the deployment](#12-verify-the-deployment)
13. [Open the app](#13-open-the-app)
14. [Problems solved in this setup](#14-problems-solved-in-this-setup)
15. [Troubleshooting](#15-troubleshooting)

---

## 1. Architecture

| Tier | Technology | Runs as |
|---|---|---|
| Presentation | HTML, CSS and JavaScript, bundled with webpack | Static files served by the Node.js container |
| Application | Node.js and Express REST API | `Deployment/nodejs-app`, port 5000 |
| Data | MySQL 8.4 with a 2 GiB volume | `StatefulSet/mysql`, port 3306 |

```mermaid
flowchart LR
    B[Browser] --> A["Port-forward or<br/>Cloudflare Tunnel"]
    A --> S["Service<br/>nodejs-service:5000"]
    subgraph cluster ["minikube, namespace qa"]
        S --> P["Pod<br/>nodejs-app"]
        P --> M["Service<br/>mysql:3306"]
        M --> D["Pod mysql-0"]
        D --> V[("Volume<br/>2 GiB")]
    end
```

**API**

| Method | Path | Action |
|---|---|---|
| `GET` | `/api/users` | List users |
| `POST` | `/api/users` | Add a user |
| `PUT` | `/api/users/:id` | Update a user |
| `DELETE` | `/api/users/:id` | Delete a user |
| `GET` | `/healthz` | Is the server running? |
| `GET` | `/readyz` | Can the server reach the database? |

**Repository layout**

```text
.github/workflows/QA.yml     QA pipeline
client/                      User interface
server/                      Express API (server.js)
k8-manifests/qa/             Kubernetes manifests for QA
k8-manifests/qa/mysql/       MySQL StatefulSet and Service
Dockerfile                   Multi-stage build: client, then server
sonar-project.properties     SonarQube settings
```

## 2. Pipeline

The workflow is [`.github/workflows/QA.yml`](.github/workflows/QA.yml).

```mermaid
flowchart TD
    A[Push to QA] --> B[Gitleaks]
    B --> C["Checkov<br/>Terraform, Kubernetes, Dockerfile"]
    B --> D["Trivy file scan<br/>client and server"]
    C --> E["Lint and test<br/>client and server"]
    D --> E
    E --> F["SonarQube<br/>optional"]
    E --> G[Client build]
    F --> H["Docker build, Trivy image scan,<br/>push to Docker Hub, SBOM"]
    G --> H
    H --> I["Update image tag in<br/>k8-manifests/qa"]
    I --> J["Deploy to minikube<br/>self-hosted Windows runner"]
```

| Stage | What it does | Runs on |
|---|---|---|
| Gitleaks | Looks for committed secrets | `ubuntu-latest` |
| Checkov | Looks for insecure configuration | `ubuntu-latest` |
| Trivy file scan | Looks for vulnerable npm packages | `ubuntu-latest` |
| Lint and test | Runs the `lint` and `test` npm scripts, if they exist | `ubuntu-latest` |
| SonarQube | Code quality and quality gate. A failure doesn't stop the pipeline | `ubuntu-latest` |
| Client build | Checks that the interface builds | `ubuntu-latest` |
| Docker | Builds and scans the image, pushes it, and creates SBOMs | `ubuntu-latest` |
| Update manifest | Commits the new image tag to `QA` | `ubuntu-latest` |
| Deploy | Applies the manifests to minikube and waits for the rollout | Self-hosted Windows runner |

- Images are tagged with the full commit SHA, and also `latest`. QA always deploys the SHA.
- The scans report findings but don't block the pipeline yet. Reports are attached to each run under **Artifacts**.
- The pipeline starts when `client/`, `server/`, `Dockerfile` or `QA.yml` changes. A change to this README doesn't start it.

## 3. Credentials at a glance

> **Never commit a real password or token.** Values in `<ANGLE_BRACKETS>` are placeholders. If a real one is ever committed, revoke it straight away, because it stays in the Git history.

| Credential | Stored in | Value | Used for |
|---|---|---|---|
| `DOCKERHUB_USERNAME` | GitHub **variable** | `12karthik02` | Docker Hub login in the pipeline |
| `DOCKERHUB_TOKEN` | GitHub **secret** | `<DOCKERHUB_READ_WRITE_TOKEN>` | Pushing images |
| `dockerhub-regcred` | Kubernetes secret | `<DOCKERHUB_READ_TOKEN>` | Pulling images into minikube |
| `mysql-secret` | Kubernetes secret | `<MYSQL_ROOT_PASSWORD>`, `<MYSQL_APP_PASSWORD>` | MySQL and the app's database login |
| `SONAR_TOKEN` | GitHub **secret** (optional) | `<SONARQUBE_TOKEN>` | SonarQube login |
| `SONAR_HOST_URL` | GitHub **secret** (optional) | `<SONARQUBE_URL>` | SonarQube address |

GitHub and minikube keep separate secrets, and neither can read the other's. The MySQL passwords stay in minikube and are never sent to GitHub.

## 4. Install the tools

You need Windows 10 or 11 (64-bit), virtualization turned on in the BIOS, and at least 16 GB of RAM.

Open **PowerShell as Administrator**:

```powershell
winget install --exact --id Docker.DockerDesktop
winget install --exact --id Git.Git
winget install --exact --id Kubernetes.kubectl
winget install --exact --id Kubernetes.minikube
```

Allow local scripts to run. Without this, the deploy job fails:

```powershell
Set-ExecutionPolicy RemoteSigned -Scope LocalMachine
```

Restart the PC if Docker Desktop asks. Then open a new **PowerShell** window and check:

```powershell
docker --version
git --version
kubectl version --client
minikube version
Get-ExecutionPolicy
```

The last command should print `RemoteSigned`.

## 5. Set up Docker Desktop

1. Start Docker Desktop and accept the terms.
2. Under **Settings > General**, keep **Use the WSL 2 based engine** on.
3. Wait until it says **Engine running**.

Docker Desktop must be running whenever minikube is, because minikube runs inside a Docker container.

## 6. Create the Docker Hub tokens

1. Sign in at [hub.docker.com](https://hub.docker.com).
2. Create a repository named `my-project`, if it doesn't exist.
3. Open **Account settings > Personal access tokens** and create two tokens:

| Token | Permission | Goes into |
|---|---|---|
| `github-actions-qa` | Read & Write | GitHub secret `DOCKERHUB_TOKEN` |
| `minikube-qa` | Read | Kubernetes secret `dockerhub-regcred` |

Copy each token when it appears, because Docker Hub shows it only once. Two tokens mean you can replace one without breaking the other.

## 7. Set up minikube

```powershell
minikube config set driver docker
minikube start --cpus=4 --memory=8192
```

On a PC with 16 GB of RAM, use `--cpus=2 --memory=4096`.

Check it:

```powershell
minikube status
kubectl config current-context
kubectl get nodes
```

The context must be `minikube`, and the node should be `Ready`.

**Everyday commands**

| Command | Result |
|---|---|
| `minikube start` | Starts the cluster, for example after a reboot |
| `minikube stop` | Stops it and keeps all data |
| `minikube delete` | Deletes the cluster, its data and its secrets |

## 8. Create the Kubernetes secrets

Use **PowerShell**, not Command Prompt, and keep the same window open for all the steps. `Read-Host` asks for each value, so passwords don't end up in your command history.

**1. Create the namespace:**

```powershell
kubectl create namespace qa
```

**2. Enter the values.** Run these one at a time. Use only letters and digits in the passwords:

```powershell
$MySQLrootPw = (Read-Host "MySQL root password").Trim()
```

```powershell
$MySQLappPw = (Read-Host "MySQL app password").Trim()
```

```powershell
$token = (Read-Host "Docker Hub READ token").Trim()
```

**3. Check that none of them is empty.** This prints only the lengths:

```powershell
$MySQLrootPw.Length; $MySQLappPw.Length; $token.Length
```

**4. Create the database secret:**

```powershell
kubectl create secret generic mysql-secret -n qa `
  --from-literal=MYSQL_ROOT_PASSWORD="$MySQLrootPw" `
  --from-literal=MYSQL_DATABASE=test_db `
  --from-literal=MYSQL_USER=appuser `
  --from-literal=MYSQL_PASSWORD="$MySQLappPw"
```

**5. Create the Docker Hub secret:**

```powershell
kubectl create secret docker-registry dockerhub-regcred -n qa `
  --docker-username=12karthik02 `
  --docker-password="$token"
```

**6. Check both.** This shows names and sizes, not values:

```powershell
kubectl describe secret mysql-secret dockerhub-regcred -n qa
```

| Secret | Key | Used by |
|---|---|---|
| `mysql-secret` | `MYSQL_ROOT_PASSWORD` | MySQL |
| `mysql-secret` | `MYSQL_DATABASE` | MySQL and the app |
| `mysql-secret` | `MYSQL_USER` | MySQL and the app |
| `mysql-secret` | `MYSQL_PASSWORD` | MySQL and the app |
| `dockerhub-regcred` | `.dockerconfigjson` | The app's image pull |

### Change a secret later

Delete it, then create it again with the steps above:

```powershell
kubectl delete secret dockerhub-regcred -n qa
```

**The MySQL passwords are different.** MySQL saves them on its volume the first time it starts, so a new secret alone doesn't change them. To reset QA, recreate `mysql-secret` and then run the commands below. **They delete all QA data:**

```powershell
kubectl delete statefulset mysql -n qa
kubectl delete pvc --all -n qa
```

Then re-run the deploy job.

## 9. Configure GitHub Actions

Open the repository, then **Settings > Secrets and variables > Actions**.

| Tab | Name | Value |
|---|---|---|
| Variables | `DOCKERHUB_USERNAME` | `12karthik02` |
| Secrets | `DOCKERHUB_TOKEN` | `<DOCKERHUB_READ_WRITE_TOKEN>` |

Add them as **repository** values, not environment values.

**Protect the runner.** This repository is public. Under **Settings > Actions > General**, require approval for all external contributors, so that pull requests from strangers can't run code on your PC.

### SonarQube (optional)

The SonarQube job runs on a GitHub-hosted runner, which can't reach a server on a home PC. It therefore fails at the moment, and `continue-on-error: true` lets the pipeline carry on.

To get real results, SonarQube must be reachable from the runner. Either host it at an address GitHub can reach, or run the job on a self-hosted Linux runner next to SonarQube. Then:

1. In SonarQube, create a project with the key from `sonar-project.properties`.
2. Generate a token under **My Account > Security**.
3. Add `SONAR_TOKEN` and `SONAR_HOST_URL` as GitHub secrets.

## 10. Set up the self-hosted runner

GitHub's own runners can't reach a cluster on a home PC. A self-hosted runner on the same PC connects out to GitHub, picks up the deploy job and runs `kubectl` locally.

### Register it

1. In the repository, open **Settings > Actions > Runners > New self-hosted runner**.
2. Choose **Windows** and **x64**.
3. Open a normal PowerShell window, not in `system32`, and create a folder:

```powershell
mkdir C:\actions-runner
cd C:\actions-runner
```

4. Run the **Download** commands shown on the GitHub page.
5. Run the **Configure** command shown there. It looks like this:

```powershell
.\config.cmd --url https://github.com/Karthik-1202/NodeJS-3-Tier-App-DevSecOps-Project --token <RUNNER_REGISTRATION_TOKEN>
```

The registration token is temporary, so copy a new one from the page if it has expired.

6. Answer the prompts:

| Prompt | Answer |
|---|---|
| Runner group | Press Enter |
| Runner name | Press Enter |
| Additional labels | `minikube-windows-runner` |
| Work folder | Press Enter |
| Run as service | `N` |

Don't run it as a service. A service uses a different Windows account, which can't see your minikube cluster.

### Start it

```powershell
cd C:\actions-runner
.\run.cmd
```

Wait for `Listening for Jobs`, and leave the window open.

### Check it

Under **Settings > Actions > Runners**, it should be **Idle** with these labels: `self-hosted`, `Windows`, `X64` and `minikube-windows-runner`. They must match the deploy job:

```yaml
runs-on: [self-hosted, windows, x64, minikube-windows-runner]
```

### Stop it

Press **Ctrl+C** in its window, or run this from another PowerShell window:

```powershell
Stop-Process -Name "Runner.Listener" -Force
```

Let a running job finish first, because stopping the runner makes that job fail.

### Remove it

On GitHub, open the runner and choose **Remove** to get a removal token. Then:

```powershell
.\config.cmd remove --token <RUNNER_REMOVAL_TOKEN>
```

## 11. Run the pipeline

**Before each run, check that:**

- Docker Desktop is running
- `minikube status` shows everything running
- the self-hosted runner shows **Idle** in GitHub ([section 10](#10-set-up-the-self-hosted-runner))

**Push a change:**

```powershell
git clone -b QA https://github.com/Karthik-1202/NodeJS-3-Tier-App-DevSecOps-Project.git
cd NodeJS-3-Tier-App-DevSecOps-Project

# make your change, then:
git add -A
git commit -m "Describe the change"
git pull --rebase origin QA
git push origin QA
```

The pull matters, because the pipeline commits the new image tag back to `QA` after every build.

Follow the run in the **Actions** tab. If only the deploy job failed because of something on your PC, fix it and choose **Re-run jobs > Re-run failed jobs**. The image isn't built again.

**What the deploy job does**

1. Checks that minikube is running and that the context is `minikube`
2. Creates the `qa` namespace if it's missing
3. Checks that `mysql-secret` and `dockerhub-regcred` exist
4. Deploys MySQL and waits until it's ready
5. Deploys the app, its Service and its Ingress
6. Waits for the app rollout, and prints the logs if it fails

The Ingress is written for an AWS load balancer and has no effect on minikube.

## 12. Verify the deployment

```powershell
# Pods should be 1/1 Running, and the volume claim Bound
kubectl get pods,svc,pvc -n qa

# Which image is running?
kubectl get deployment nodejs-app -n qa -o jsonpath='{.spec.template.spec.containers[0].image}'

# Should include: Users table initialized or already exists.
kubectl logs deployment/nodejs-app -n qa
```

**Test that data survives a restart.** Add a user in the app, then:

```powershell
kubectl delete pod mysql-0 -n qa
kubectl rollout status statefulset/mysql -n qa
```

Refresh the page. The user should still be there.

## 13. Open the app

`nodejs-service` is a `ClusterIP` service, so it can't be reached from outside the cluster without one of these tunnels.

### On this PC

```powershell
kubectl port-forward -n qa svc/nodejs-service 5000:5000
```

Open <http://localhost:5000>. It works while the command is running. Press **Ctrl+C** to stop.

### On the internet, for a demo

A free Cloudflare quick tunnel gives the app a temporary public address. It needs no account and no router changes.

> **The app has no login.** Anyone with the link can add, edit and delete users. Use made-up data, and remove the tunnel when you finish.

```powershell
# Start the tunnel inside the cluster
kubectl create deployment cloudflared -n qa --image=cloudflare/cloudflared:latest -- cloudflared tunnel --no-autoupdate --url http://nodejs-service:5000

# Wait about 30 seconds, then get the public address
kubectl logs deployment/cloudflared -n qa | Select-String "trycloudflare.com"

# Take it offline
kubectl delete deployment cloudflared -n qa
```

In Command Prompt, use `findstr trycloudflare.com` instead of `Select-String`. The address changes whenever the tunnel pod restarts.

## 14. Problems solved in this setup

| Problem | Cause | Fix |
|---|---|---|
| App couldn't log in to MySQL 8.4 | The old `mysql` driver doesn't support `caching_sha2_password` | Switched to `mysql2` |
| `mysql2` refused to connect without TLS | It doesn't fetch the server's public key by default | Set `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true`. MySQL is reachable only inside the cluster |
| `npm ci` failed in the pipeline | `package.json` and `package-lock.json` didn't match | Updated both together |
| App pod couldn't start | The manifest asked for a `DATABASE_URL` key that didn't exist | Removed the unused setting |
| Page returned 404 while the API worked | The server looked for the interface in the wrong folder | Corrected the path in `server.js` |
| Pipeline waited for a Linux runner | Gitleaks used a self-hosted runner | Moved it to `ubuntu-latest` |
| Deploy job: "running scripts is disabled" | Windows PowerShell blocks scripts by default | `Set-ExecutionPolicy RemoteSigned` |
| Text typed into the Name field could run as code | The old page inserted it as HTML | The new interface inserts it as plain text |

## 15. Troubleshooting

| What you see | Likely cause | What to do |
|---|---|---|
| Deploy job stays **Queued** | The runner is offline or its label is wrong | Start `run.cmd` and check the labels |
| `running scripts is disabled on this system` | PowerShell policy | Run the `Set-ExecutionPolicy` command in section 4 |
| `Minikube cluster is not running` | minikube is stopped, or the runner uses another Windows account | Run `minikube start` and `run.cmd` from the same account |
| `mysql-secret is missing` | The secret was never created, or the cluster was deleted | Repeat section 8 |
| `either --from-file or the combination of --docker-username...` | `$token` is empty | Enter it again in the same window |
| `ImagePullBackOff` | The Docker Hub read token is wrong or expired | Recreate `dockerhub-regcred` |
| `CreateContainerConfigError` | A secret or key is missing | `kubectl describe pod -l app=nodejs-app -n qa` |
| `Access denied` in the app log | The MySQL password changed after the first start | Reset MySQL as shown in section 8 |
| Push to Docker Hub is denied | The GitHub token is read-only | Create one with Read & Write permission |
| `git push` is rejected | The pipeline has committed a new image tag | `git pull --rebase origin QA`, then push again |
| `'Select-String' is not recognized` | You're in Command Prompt | Type `powershell` and press Enter |

**Useful commands**

```powershell
kubectl get pods -n qa
kubectl describe pod <POD_NAME> -n qa
kubectl logs <POD_NAME> -n qa
kubectl get events -n qa --sort-by=.lastTimestamp
```
=======
# NodeJS-3-Tier-App-DevSecOps-Project

---
### Note: Below is a sample single stage Docker file , the current project uses multi stage dockerfile

```dockerfile
FROM node:20-alpine

WORKDIR /usr/src/app/client
COPY client/package*.json
RUN npm install
COPY client/ ./
RUN npm run build

WORKDIR /usr/src/app/server
COPY server/package*.json
RUN npm install --omit=dev
COPY server/ ./

RUN mkdir -p ./public && cp -R /usr/src/app/client/public/* ./public/

ENV NODE_ENV=production

RUN addground -S appgroup && adduser -S appuser -G appgroup
RUN chowm -R appuser:appgroup /usr/src/app

USER appuser

EXPOSE 5000

CMD ["npm","start"]
```

---
>>>>>>> master
