# HK SortHub — Linux VPS 部署、更新、維護與備份完整指南

本文件說明如何在 **Linux VPS（建議 Ubuntu 22.04 / 24.04 LTS）** 上部署、反向代理（HTTPS + SSE）、更新、監控維護與備份還原 **HK SortHub（香港中轉倉庫智能分撥掃描系統）**。

> **重要架構特性（部署前必讀）**
> - **後端執行方式**：生產環境直接以 `node server.ts` 執行 Express 伺服器並提供 `dist/` 靜態網頁（無需另編譯後端）。
> - **資料庫**：使用 Node.js 內建 `node:sqlite`（`DatabaseSync`，WAL 模式），資料檔位於 `data/sortation.db`（搭配 `data/sortation.db-wal`、`data/sortation.db-shm`）。
> - **必須單進程執行**：因 SQLite 寫入鎖與記憶體內快取／SSE 連線池，PM2 **必須使用 `fork` 模式且 `instances: 1`**（不可開啟 cluster 模式）。
> - **HTTPS 必要條件**：現場掃描端使用瀏覽器相機掃描條碼，行動裝置瀏覽器**強制要求 HTTPS** 才能開啟攝影機權限。

---

## 1. 系統需求與環境準備

### 1.1 最低與建議硬體規格

| 項目 | 最低規格 | 建議規格（中大型倉 / 多裝置同步） |
| --- | --- | --- |
| 作業系統 | Ubuntu 22.04 LTS (64-bit) | Ubuntu 24.04 LTS (64-bit) |
| CPU | 1 vCPU | 2 vCPU |
| 記憶體 (RAM) | 1 GB（建議加 2 GB Swap） | 2–4 GB |
| 磁碟空間 | 20 GB SSD | 40 GB+ SSD（保留備份空間） |
| 網域 | 需綁定一個指向 VPS IP 的網域（供 HTTPS 憑證使用） | 例：`sort.yourdomain.com` |

### 1.2 更新系統與安裝基礎工具

以具備 `sudo` 權限的使用者登入 VPS：

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git build-essential nginx certbot python3-certbot-nginx sqlite3 ufw
```

### 1.3 建立獨立部署使用者（建議，避免以 root 執行）

```bash
sudo adduser --disabled-password --gecos "" sorthub
sudo usermod -aG sudo sorthub
```

若您直接透過 SSH 連入 `sorthub`，可將您的 SSH 公鑰複製過去：

```bash
sudo mkdir -p /home/sorthub/.ssh
sudo cp ~/.ssh/authorized_keys /home/sorthub/.ssh/
sudo chown -R sorthub:sorthub /home/sorthub/.ssh
sudo chmod 700 /home/sorthub/.ssh && sudo chmod 600 /home/sorthub/.ssh/authorized_keys
```

### 1.4 設定防火牆（UFW）

僅開放 SSH、HTTP、HTTPS，**切勿將後端 `3000` 埠直接暴露給公網**：

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
sudo ufw status
```

### 1.5 安裝 Node.js 22 LTS（關鍵版本需求）

本系統依賴 Node.js 內建的 `node:sqlite` 與原生 TypeScript 執行能力，**必須使用 Node.js `v22.18.0` 以上（建議最新 22 LTS）**。

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v
npm -v
```

確認輸出為 `v22.18.0` 或更高版本（例如 `v22.24.0`）。

> 若環境僅能安裝 `v22.6`–`v22.17`，執行 `node server.ts` 時需額外加上 `--experimental-strip-types` 參數；`v22.18+` 則預設已啟用無需加參數。

### 1.6 安裝 PM2（進程管理與開機自動重啟）

```bash
sudo npm install -g pm2
pm2 -v
```

### 1.7（選用）若主機僅有 1 GB RAM，建議加入 2 GB Swap

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

---

## 2. 首次安裝與建置步驟

切換至部署目錄並以 `sorthub` 使用者操作：

```bash
sudo mkdir -p /opt/hk-sorthub /var/backups/hk-sorthub
sudo chown -R sorthub:sorthub /opt/hk-sorthub /var/backups/hk-sorthub
sudo su - sorthub
```

### 2.1 取得原始碼

**方式 A：透過 Git Clone（推薦，後續更新最方便）**

```bash
git clone <您的儲存庫網址> /opt/hk-sorthub
cd /opt/hk-sorthub
```

**方式 B：透過 SCP 上傳壓縮檔（排除 `node_modules`、`dist`、`data`、`.env`）**

在本機上傳後於 VPS 解壓至 `/opt/hk-sorthub` 並進入該目錄：

```bash
cd /opt/hk-sorthub
```

### 2.2 設定環境變數（`.env`）

複製範例檔並編輯：

```bash
cp .env.example .env
chmod 600 .env
nano .env
```

填入實際參數（僅列出本系統實際使用項目，無使用之金鑰可保留註解或留空）：

```env
NODE_ENV=production
PORT=3000

# 你的正式網域網址
APP_URL="https://sort.yourdomain.com"

# 後端地理編碼 API 金鑰（二擇一或兩者皆填以支援自動備援）
MAPTILER_API_KEY="您的_MapTiler_金鑰"
GOOGLE_MAPS_API_KEY="您的_Google_Maps_後端金鑰"

# 前端地圖預覽金鑰（注意：此變數會在 npm run build 時打包進 dist/）
VITE_GOOGLE_MAPS_API_KEY="您的_Google_Maps_瀏覽器金鑰"
```

> **API 金鑰安全建議**
> - `GOOGLE_MAPS_API_KEY`（後端 REST）：於 Google Cloud Console 設定 **IP 位址限制**為 VPS 公網 IP，僅允許 Geocoding API。
> - `VITE_GOOGLE_MAPS_API_KEY`（瀏覽器地圖）：設定 **HTTP 參照網址限制**為 `https://sort.yourdomain.com/*`，僅允許 Maps JavaScript API。
> - **每次修改 `VITE_GOOGLE_MAPS_API_KEY` 後，必須重新執行 `npm run build` 才會生效。**
> - `MAPTILER_API_KEY`：由後端代理呼叫，不會暴露給瀏覽器。

### 2.3 安裝相依套件、檢查型別並建置前端

```bash
cd /opt/hk-sorthub
npm install
npm run lint
npm run build
```

確認：
- `npm run lint`（`tsc --noEmit`）無錯誤。
- `dist/` 目錄與 `dist/index.html` 已正確產生。

> 小提示：首次執行 `npm install` 若產生 `package-lock.json`，後續更新即可改用 `npm ci` 以確保版本完全一致。

### 2.4 設定資料庫目錄

```bash
mkdir -p /opt/hk-sorthub/data
chmod 750 /opt/hk-sorthub/data
```

首次啟動伺服器時，系統會自動建立 `data/sortation.db` 與所有資料表（`dispatch_zones`、`parcels`、`scan_logs`、`geocode_cache`、`app_settings`），並以預設 7 天同步視窗初始化設定。

---

## 3. 使用 PM2 啟動服務（建議）

### 3.1 建立 `ecosystem.config.cjs`

在 `/opt/hk-sorthub/ecosystem.config.cjs` 建立設定檔：

```bash
cat <<'EOF' > /opt/hk-sorthub/ecosystem.config.cjs
module.exports = {
  apps: [
    {
      name: 'hk-sorthub',
      cwd: '/opt/hk-sorthub',
      script: 'server.ts',
      interpreter: 'node',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
      },
      error_file: '/opt/hk-sorthub/logs/pm2-error.log',
      out_file: '/opt/hk-sorthub/logs/pm2-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      merge_logs: true,
      kill_timeout: 5000,
    },
  ],
};
EOF
mkdir -p /opt/hk-sorthub/logs
```

> 若 Node.js 版本介於 `22.6`–`22.17`，請在設定中加入 `interpreter_args: '--experimental-strip-types'`。

### 3.2 啟動並設定開機自動啟動

```bash
cd /opt/hk-sorthub
pm2 start ecosystem.config.cjs
pm2 save
pm2 status
```

接著設定 systemd 開機啟動（**PM2 會印出一行 `sudo env ...` 指令，複製並執行它**）：

```bash
pm2 startup systemd -u sorthub --hp /home/sorthub
```

### 3.3 本機健康檢查

```bash
curl -s http://127.0.0.1:3000/api/providers/status && echo
curl -s http://127.0.0.1:3000/api/settings && echo
curl -s http://127.0.0.1:3000/api/sync/recent | head -c 200 && echo
```

三條指令皆應回傳正常 JSON（分別顯示金鑰就緒狀態、同步天數與篩選偏好、近期同步資料）。

### 3.4（替代方案）不使用 PM2，改用純 `systemd` 服務

若團隊偏好系統原生 `systemd`，退出 `sorthub` 回到具備 `sudo` 權限帳號執行：

```bash
sudo tee /etc/systemd/system/hk-sorthub.service > /dev/null <<'EOF'
[Unit]
Description=HK SortHub Transit Warehouse Sortation Server
After=network.target

[Service]
Type=simple
User=sorthub
Group=sorthub
WorkingDirectory=/opt/hk-sorthub
Environment=NODE_ENV=production
Environment=PORT=3000
ExecStart=/usr/bin/node /opt/hk-sorthub/server.ts
Restart=always
RestartSec=5
KillSignal=SIGINT
TimeoutStopSec=10

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now hk-sorthub
sudo systemctl status hk-sorthub
```

查看日誌：`sudo journalctl -u hk-sorthub -f`。

---

## 4. Nginx 反向代理與 HTTPS 設定

退出 `sorthub` 回到具備 `sudo` 權限的使用者執行以下設定。

### 4.1 建立 Nginx 站點設定

將 `sort.yourdomain.com` 替換為您的實際網域：

```bash
sudo tee /etc/nginx/sites-available/hk-sorthub > /dev/null <<'EOF'
server {
    listen 80;
    listen [::]:80;
    server_name sort.yourdomain.com;

    # 允許上傳較大的 KML/KMZ 或批次寫入 JSON（後端上限為 10mb）
    client_max_body_size 15M;

    # 安全性標頭
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    # SSE 即時多裝置同步專用路徑（必須關閉緩衝與延長逾時）
    location /api/events {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_cache off;
        chunked_transfer_encoding off;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
    }

    # 一般 API 與前端靜態資源
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_read_timeout 180s;
        proxy_send_timeout 180s;
    }
}
EOF
```

### 4.2 啟用站點並測試設定

```bash
sudo ln -sf /etc/nginx/sites-available/hk-sorthub /etc/nginx/sites-enabled/hk-sorthub
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

### 4.3 申請免費 Let's Encrypt HTTPS 憑證（啟用相機掃描必須）

確認網域 DNS A 記錄已指向此 VPS 公網 IP 後執行：

```bash
sudo certbot --nginx -d sort.yourdomain.com --redirect
```

驗證自動續期排程是否正常：

```bash
sudo certbot renew --dry-run
```

### 4.4 驗證正式網址

以瀏覽器開啟 `https://sort.yourdomain.com`，確認：
1. 網址列顯示安全鎖頭（HTTPS）。
2. 「現場掃描端」可正常要求並開啟手機／平板攝影機權限。
3. 「管理後台」左下角顯示 **SQLite WAL · 即時同步中**。
4. 多開兩個瀏覽器分頁，變更「系統設定」或掃描運單後可即時同步更新。

---

## 5. 日常更新與回滾流程

> **黃金原則**：任何更新前**先備份資料庫**；如透過壓縮檔覆蓋更新，務必排除 `data/`、`.env`、`logs/`、`ecosystem.config.cjs`。

### 5.1 標準更新步驟（Git 部署）

切換至 `sorthub` 使用者：

```bash
sudo su - sorthub
cd /opt/hk-sorthub

# 1. 更新前強制備份 SQLite 資料庫（WAL 安全熱備份）
sqlite3 /opt/hk-sorthub/data/sortation.db ".backup '/var/backups/hk-sorthub/pre_update_$(date +%Y%m%d_%H%M%S).db'"

# 2. 記錄目前版本 commit（供緊急回滾用）
git rev-parse HEAD > /var/backups/hk-sorthub/last_good_commit.txt

# 3. 拉取最新程式碼
git pull --ff-only

# 4. 安裝／更新相依套件（若有 package-lock.json 建議改用 npm ci）
npm install

# 5. 型別檢查與重新建置前端 dist/
npm run lint
npm run build

# 6. 重啟後端服務
pm2 restart hk-sorthub

# 7. 驗證服務狀態與健康檢查
pm2 status
sleep 2
curl -sf http://127.0.0.1:3000/api/settings && echo
curl -sf http://127.0.0.1:3000/api/providers/status && echo
```

（若使用 `systemd`，步驟 6 改為 `sudo systemctl restart hk-sorthub`。）

### 5.2 壓縮檔手動更新注意事項

若不是使用 Git，請只上傳原始碼並於解壓覆蓋時明確排除：
- `data/`（所有運單、分撥圖層、掃描紀錄、快取、設定）
- `.env`（API 金鑰與埠號）
- `ecosystem.config.cjs`、`logs/`

完成覆蓋後一樣執行 `npm install && npm run lint && npm run build && pm2 restart hk-sorthub`。

### 5.3 僅修改環境變數時的重啟方式

- **修改後端變數**（`MAPTILER_API_KEY`、`GOOGLE_MAPS_API_KEY`、`PORT`）：
  ```bash
  pm2 restart hk-sorthub
  ```
- **修改前端變數**（`VITE_GOOGLE_MAPS_API_KEY`）：
  ```bash
  cd /opt/hk-sorthub && npm run build && pm2 restart hk-sorthub
  ```

### 5.4 更新失敗時的緊急回滾

```bash
sudo su - sorthub
cd /opt/hk-sorthub

# 1. 停止服務
pm2 stop hk-sorthub

# 2. 切回上一版 commit
git checkout "$(cat /var/backups/hk-sorthub/last_good_commit.txt)"

# 3. 若本次更新有資料庫異常，才需還原備份（見第 6.3 節）

# 4. 重新安裝與建置並啟動
npm install
npm run build
pm2 start hk-sorthub
```

---

## 6. 資料庫與設定備份／還原策略

### 6.1 需要備份的關鍵檔案

| 路徑 | 內容 | 重要性 |
| --- | --- | --- |
| `/opt/hk-sorthub/data/sortation.db` | 分撥多邊形 (`dispatch_zones`)、全部運單 (`parcels`)、掃描日誌 (`scan_logs`)、地理編碼快取 (`geocode_cache`)、系統設定 (`app_settings`，含同步天數與行政區/段碼偏好) | 極高 |
| `/opt/hk-sorthub/.env` | API 金鑰與正式環境參數 | 高（需加密或限制權限 `600`） |
| `/opt/hk-sorthub/ecosystem.config.cjs` | PM2 啟動參數 | 中 |
| `/etc/nginx/sites-available/hk-sorthub` | Nginx 反向代理與 SSE 設定 | 中 |

> **切勿在服務運行時直接 `cp sortation.db`**！SQLite WAL 模式下近期寫入可能暫存在 `sortation.db-wal` 中，直接複製單檔可能造成資料遺失或檔案損毀。**請一律使用 `sqlite3 .backup` 指令進行線上一致性熱備份。**

### 6.2 建立自動備份腳本（含完整性檢查與保留天數清理）

以 `sorthub` 建立 `/opt/hk-sorthub/scripts/backup.sh`：

```bash
mkdir -p /opt/hk-sorthub/scripts
cat <<'EOF' > /opt/hk-sorthub/scripts/backup.sh
#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/opt/hk-sorthub"
DB_FILE="${APP_DIR}/data/sortation.db"
BACKUP_DIR="/var/backups/hk-sorthub"
KEEP_DAYS=30
STAMP="$(date +%Y%m%d_%H%M%S)"
OUT_DB="${BACKUP_DIR}/sortation_${STAMP}.db"
OUT_GZ="${OUT_DB}.gz"

mkdir -p "${BACKUP_DIR}"

if [ ! -f "${DB_FILE}" ]; then
  echo "[$(date -Is)] ERROR: Database not found at ${DB_FILE}" >&2
  exit 1
fi

# 1. SQLite WAL 安全熱備份
sqlite3 "${DB_FILE}" ".backup '${OUT_DB}'"

# 2. 驗證備份檔完整性
CHECK="$(sqlite3 "${OUT_DB}" "PRAGMA integrity_check;")"
if [ "${CHECK}" != "ok" ]; then
  echo "[$(date -Is)] ERROR: Integrity check failed: ${CHECK}" >&2
  rm -f "${OUT_DB}"
  exit 1
fi

# 3. 壓縮並限制讀取權限
gzip -9 "${OUT_DB}"
chmod 600 "${OUT_GZ}"

# 4. 同時備份 .env 與 PM2 設定（若尚未備份最新內容）
if [ -f "${APP_DIR}/.env" ]; then
  cp "${APP_DIR}/.env" "${BACKUP_DIR}/env_latest.bak"
  chmod 600 "${BACKUP_DIR}/env_latest.bak"
fi
if [ -f "${APP_DIR}/ecosystem.config.cjs" ]; then
  cp "${APP_DIR}/ecosystem.config.cjs" "${BACKUP_DIR}/ecosystem_latest.bak"
fi

# 5. 自動清除超過 30 天的舊備份
find "${BACKUP_DIR}" -name "sortation_*.db.gz" -type f -mtime +${KEEP_DAYS} -delete

echo "[$(date -Is)] OK: Backup created ${OUT_GZ} ($(du -h "${OUT_GZ}" | cut -f1))"
EOF
chmod +x /opt/hk-sorthub/scripts/backup.sh
```

先手動測試一次：

```bash
/opt/hk-sorthub/scripts/backup.sh
ls -lh /var/backups/hk-sorthub/
```

設定每日凌晨 03:30（建議確認 VPS 時區為 `Asia/Hong_Kong`）自動備份：

```bash
sudo timedatectl set-timezone Asia/Hong_Kong
crontab -e
```

加入以下排程：

```cron
30 3 * * * /opt/hk-sorthub/scripts/backup.sh >> /opt/hk-sorthub/logs/backup.log 2>&1
```

### 6.3 異地備份建議

避免 VPS 硬碟故障導致備份一併遺失，建議搭配以下任一方式將 `/var/backups/hk-sorthub/` 同步至異地：
- **rclone（推薦）**：同步至 Google Drive / Cloudflare R2 / AWS S3。
- **rsync over SSH**：定時同步至另一台主機或辦公室 NAS：
  ```bash
  rsync -avz /var/backups/hk-sorthub/ backupuser@backup-host:/nas/hk-sorthub-backups/
  ```
- **手動下載至本機電腦**：
  ```bash
  scp sorthub@你的VPS_IP:/var/backups/hk-sorthub/sortation_*.db.gz ./
  ```

### 6.4 資料庫還原演練步驟

建議每季至少驗證一次還原流程。還原時**務必先停止服務並移除舊的 `-wal` 與 `-shm` 檔**：

```bash
sudo su - sorthub

# 1. 停止服務
pm2 stop hk-sorthub

# 2. 暫存目前資料庫（避免操作失誤）
mv /opt/hk-sorthub/data/sortation.db /opt/hk-sorthub/data/sortation.db.before_restore 2>/dev/null || true
rm -f /opt/hk-sorthub/data/sortation.db-wal /opt/hk-sorthub/data/sortation.db-shm

# 3. 解壓並還原指定日期備份
gunzip -c /var/backups/hk-sorthub/sortation_20261227_033000.db.gz > /opt/hk-sorthub/data/sortation.db

# 4. 驗證完整性
sqlite3 /opt/hk-sorthub/data/sortation.db "PRAGMA integrity_check;"
sqlite3 /opt/hk-sorthub/data/sortation.db "SELECT COUNT(*) AS parcels FROM parcels; SELECT COUNT(*) AS zones FROM dispatch_zones;"

# 5. 重新啟動服務並驗證 API
pm2 start hk-sorthub
curl -sf http://127.0.0.1:3000/api/settings && echo
```

---

## 7. 系統維護與效能監控

### 7.1 安裝 PM2 日誌輪替（避免日誌塞滿磁碟）

```bash
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 20M
pm2 set pm2-logrotate:retain 14
pm2 set pm2-logrotate:compress true
```

### 7.2 常用日常維護指令

```bash
# 查看進程狀態、CPU 與記憶體
pm2 status
pm2 monit

# 即時查看應用日誌
pm2 logs hk-sorthub --lines 100

# 檢查磁碟空間、記憶體與資料庫檔案大小
df -h
free -h
ls -lh /opt/hk-sorthub/data/

# 檢查 SQLite 資料表筆數
sqlite3 /opt/hk-sorthub/data/sortation.db \
  "SELECT 'zones', COUNT(*) FROM dispatch_zones
   UNION ALL SELECT 'parcels', COUNT(*) FROM parcels
   UNION ALL SELECT 'scan_logs', COUNT(*) FROM scan_logs
   UNION ALL SELECT 'geocode_cache', COUNT(*) FROM geocode_cache;"
```

### 7.3 SQLite WAL 維護與空間最佳化

一般情況下 SQLite 會自動執行 WAL checkpoint；若批次匯入大量資料後發現 `sortation.db-wal` 異常龐大，可手動整理（無需停機）：

```bash
sqlite3 /opt/hk-sorthub/data/sortation.db "PRAGMA wal_checkpoint(TRUNCATE);"
```

若運行數年後想壓縮整理主資料庫檔案（建議半年至一年於非作業時段執行，需短暫停機）：

```bash
pm2 stop hk-sorthub
sqlite3 /opt/hk-sorthub/data/sortation.db "VACUUM;"
pm2 start hk-sorthub
```

> **Google Maps 座標快取合規說明**：系統會在啟動與批次寫入運單時自動清除超過 **29 天**的 Google 原始經緯度與 `geocode_cache` 暫存，同時永久保留運單號、分撥代碼、區域描述與掃描紀錄，無需人工介入。

### 7.4 建議的定期維護檢查表

| 週期 | 檢查項目 |
| --- | --- |
| 每日 | 確認自動備份排程成功產出檔案且無錯誤（查看 `logs/backup.log`） |
| 每週 | `pm2 status` 確認無頻繁重啟；`df -h` 確認可用磁碟空間大於 25% |
| 每月 | `sudo apt update && sudo apt upgrade -y` 安全性更新（更新核心後重開機並驗證服務自動拉起）；檢查 Nginx / 應用錯誤日誌 |
| 每季 | 抽查異地備份並做一次測試還原；確認 Let's Encrypt 自動續期狀態（`sudo certbot certificates`） |

---

## 8. 常見問題排解（Troubleshooting）

| 症狀 | 可能原因 | 解決方式 |
| --- | --- | --- |
| 手機／平板掃描端無法開啟相機 | 未使用 HTTPS 連線，或瀏覽器已封鎖相機權限 | 確認透過 `https://` 網域開啟，並檢查 Certbot 憑證與瀏覽器網站權限 |
| 啟動報錯 `Cannot find module 'node:sqlite'` 或 `SyntaxError: Unexpected token` | Node.js 版本過舊（低於 `v22.18`） | 執行 `node -v` 確認；升級至最新 Node.js 22 LTS（或舊 22.x 加上 `--experimental-strip-types`） |
| 多裝置即時同步延遲或頻繁顯示「重新連線中」 | Nginx 未關閉 SSE 緩衝或 `proxy_read_timeout` 過短 | 檢查 `/etc/nginx/sites-available/hk-sorthub` 中 `/api/events` 區塊是否包含 `proxy_buffering off;` 與 `proxy_read_timeout 86400s;` 並執行 `sudo systemctl reload nginx` |
| 上傳大型 KML/KMZ 或批次資料回傳 HTTP `413` | Nginx 上傳上限過小 | 確認 `client_max_body_size 15M;` 已設定並重載 Nginx |
| 修改 `VITE_GOOGLE_MAPS_API_KEY` 後地圖仍顯示舊金鑰或錯誤 | `VITE_*` 變數於建置期打包進 `dist/` | 重新執行 `npm run build && pm2 restart hk-sorthub` |
| MapTiler 顯示「未設金鑰」或回傳 `401/403` | `.env` 未設定 `MAPTILER_API_KEY`，或金鑰設了網域限制但後端請求不帶 Referer | 確認 `.env` 正確填寫並重啟服務；至 MapTiler 後台將金鑰限制改為 VPS IP 或允許伺服器呼叫 |
| 出現 `SQLITE_BUSY` 或 `readonly database` | 誤開多個進程（cluster 模式），或 `data/` 檔案擁有者不是 `sorthub` | 確認 PM2 `exec_mode: 'fork'`、`instances: 1`；執行 `sudo chown -R sorthub:sorthub /opt/hk-sorthub/data` |
| 網頁重整顯示 502 Bad Gateway | 後端未啟動或崩潰 | 執行 `pm2 status` 與 `pm2 logs hk-sorthub --lines 50` 檢查啟動錯誤 |

---

## 9. 快速參考指令卡

```bash
# 服務狀態 / 日誌 / 重啟
pm2 status
pm2 logs hk-sorthub --lines 100
pm2 restart hk-sorthub

# Nginx 測試與重載
sudo nginx -t && sudo systemctl reload nginx

# SSL 憑證狀態與續期測試
sudo certbot certificates
sudo certbot renew --dry-run

# 手動立即備份資料庫
/opt/hk-sorthub/scripts/backup.sh

# 驗證後端健康狀態
curl -s http://127.0.0.1:3000/api/providers/status && echo
curl -s http://127.0.0.1:3000/api/settings && echo
```
