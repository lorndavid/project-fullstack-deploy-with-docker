# Fieldnotes

A small, containerized notes app with a plain HTML/CSS/JavaScript frontend, an Express API, and PostgreSQL.

## Run locally with Docker Compose

1. Copy `.env.example` to `.env`.
2. From this directory, run:

   ```sh
   docker compose up --build
   ```

3. Open [http://localhost:8080](http://localhost:8080) (or the port set by `APP_PORT`).

Create an account with your name, email, and password. Sign in with email and password to create, edit, and delete notes. Each account can only access its own notes.

## Project layout

- `frontend/` — static responsive UI served by Nginx; `/api` requests are proxied to the API container.
- `backend/` — Express API, JWT authentication, password hashing, and note endpoints.
- `database/` — PostgreSQL initialization SQL.
- `docker-compose.yml` — local and VPS multi-container setup.

The database data is stored in the `postgres_data` Docker volume. The initialization script runs only when that volume is first created. To intentionally reset local data, run `docker compose down -v` (this permanently deletes the notes and accounts in the volume).

## Deploy to a VPS with DuckDNS and HTTPS

These steps assume Ubuntu 24.04 LTS, the DuckDNS hostname `vidnote.duckdns.org`, and VPS IPv4 address `202.178.114.204`. Replace these values if yours differ. Never send anyone your SSH private key, account password, or DuckDNS token.

### 1. Point DuckDNS at the VPS

1. Sign in at [duckdns.org](https://www.duckdns.org/).
2. Add the subdomain `vidnote` if it is not already in your account.
3. Set its IPv4 address to `202.178.114.204` and click **update ip**.
4. From your computer, check the DNS record:

   ```powershell
   Resolve-DnsName vidnote.duckdns.org -Type A
   ```

   It should return `202.178.114.204`. If not, wait a few minutes and check again. A DuckDNS token is not needed for this manual update; keep it private if you later set up automatic updates.

### 2. Connect to Ubuntu and install Docker

From PowerShell, connect using the VPS username supplied by your hosting provider:

```powershell
ssh YOUR_USER@202.178.114.204
```

Confirm the OS is Ubuntu 24.04:

```sh
lsb_release -ds
```

Install Docker Engine and the Compose plugin from Docker's official Ubuntu repository:

```sh
sudo apt-get update
sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo docker run --rm hello-world
sudo docker compose version
```

Use `sudo` with Docker commands below. This avoids changing Docker socket permissions for your login user.

### 3. Allow web traffic through the firewalls

In the VPS provider's firewall/security-group settings, allow inbound TCP ports `80` and `443`. Also allow UDP `443` for HTTP/3 (optional). Keep your SSH port open.

If Ubuntu's UFW firewall is enabled, allow SSH before enabling web ports so you do not lock yourself out:

```sh
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw status
```

If UFW reports `Status: inactive`, do not enable it without checking whether SSH uses a non-standard port. If you have checked the SSH rule, you can enable UFW with `sudo ufw enable`.

### 4. Copy the project from Windows

Open a **second** PowerShell window on your computer (leave the SSH session open). Create an archive that excludes `.env`, then copy it to the VPS:

```powershell
tar.exe -czf "$env:TEMP\fieldnotes.tar.gz" --exclude=.env -C "D:\David Project" Docker-week8-fullstack
scp "$env:TEMP\fieldnotes.tar.gz" YOUR_USER@202.178.114.204:/tmp/fieldnotes.tar.gz
```

Back in the VPS SSH session, unpack it:

```sh
sudo mkdir -p /opt/fieldnotes
sudo tar -xzf /tmp/fieldnotes.tar.gz -C /opt/fieldnotes --strip-components=1
cd /opt/fieldnotes
```

### 5. Set production secrets on the VPS

Generate two different secrets and copy the output of each command. Do not share or commit them:

```sh
openssl rand -hex 32
openssl rand -hex 32
```

Create a root-readable environment file:

```sh
sudo install -m 600 /dev/null /opt/fieldnotes/.env
sudo nano /opt/fieldnotes/.env
```

Enter the following, replacing the two example values with the two generated secrets:

```dotenv
POSTGRES_PASSWORD=PASTE_FIRST_RANDOM_VALUE
JWT_SECRET=PASTE_SECOND_RANDOM_VALUE
APP_PORT=8080
DOMAIN=vidnote.duckdns.org
```

Save and exit nano (`Ctrl+O`, Enter, `Ctrl+X`). The frontend port is bound to the VPS loopback interface; public traffic will go through Caddy instead.

### 6. Start the production stack

From `/opt/fieldnotes`, run:

```sh
sudo docker compose --profile production up --build -d
sudo docker compose --profile production ps
```

Wait until the database and backend show as healthy. Caddy can issue the HTTPS certificate only after DNS points to this VPS and inbound ports 80 and 443 are reachable. Check its logs if needed:

```sh
sudo docker compose --profile production logs --tail=100 caddy
```

Then open [https://vidnote.duckdns.org](https://vidnote.duckdns.org). Caddy obtains and renews the HTTPS certificate automatically. The PostgreSQL database and API have no public host ports.

### 7. Updating and maintaining the deployment

To deploy updated project files, copy the new archive as in step 4, unpack it over `/opt/fieldnotes` without replacing `.env`, then run:

```sh
cd /opt/fieldnotes
sudo docker compose --profile production up --build -d
```

Back up the `postgres_data` volume regularly and store backups somewhere separate from the VPS. Do not run `docker compose down -v` on production; `-v` deletes the database and Caddy's saved certificate data.
