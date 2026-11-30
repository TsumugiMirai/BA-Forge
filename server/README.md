# BA Forge 服务器端（在线卡库、账号、团队、自制专精）

网页（GitHub Pages，<https://tsumugimirai.github.io/BA-Forge/>）的在线功能都存在项目自己的腾讯云服务器上。
本文件夹是装到服务器上的全部文件，里面没有任何密码或密钥：密钥在安装时于服务器上生成，只存在服务器里。
服务器上的服务名、路径和数据库仍叫 `ba-recard`（项目改名前起的名字），不影响使用。

## 组成

| 部分 | 位置 |
| --- | --- |
| 服务器 | 腾讯云轻量（上海），`110.42.238.185`；本机 `~/.ssh/config` 里的别名 `personal-server` |
| 网址 | `https://110.42.238.185/ba-recard/api/`，用服务器上已有的 nginx 和 Let's Encrypt IP 证书（由 `particlexx-cert-renew.timer` 自动续期，与本项目无关） |
| API | PostgREST v16.6：`/opt/ba-recard/bin/postgrest`，服务 `ba-recard-api.service`，只监听 `127.0.0.1:3020` |
| 配置（含两个密钥） | `/etc/ba-recard/postgrest.conf`（由 `postgrest.conf.template` 生成） |
| 数据库 | 本机 PostgreSQL 16 的 `ba_recard` 库：`api.cards`、`api.specs`（都带行级权限）；`private.accounts`（账号：bcrypt 哈希、昵称、角色、令牌版本）、`private.teams` 和 `private.team_members`（团队）、`private.settings`（令牌密钥）。见 `schema.sql` |
| nginx | `/etc/nginx/conf.d/ba-recard.conf`（限速）、`/etc/nginx/snippets/ba-recard.conf`（路径），外加站点 `/etc/nginx/sites-available/particlexx` 的 HTTPS server 块里一行 `include /etc/nginx/snippets/ba-recard.conf;` |
| 备份 | `ba-recard-backup.timer` 每天 04:30 → `/var/backups/ba-recard/`，保留最近 30 份 |

## 账号和登录怎么工作

- 每人一个账号，任何人都能在网页上「注册」：填账号、密码（至少 6 位）和可选的昵称（`POST /rpc/register`）。2026-11-30 起不再需要邀请码。
- 登录：网页把账号密码发到 `POST /rpc/login`（账号不分大小写），服务器用 bcrypt 比对，对了就发一个 30 天有效的令牌（JWT）。
  之后每个请求都带着它（`Authorization: Bearer …`），浏览器会记住它直到过期。
- PostgREST 每个请求前先调用 `private.check_request()`（配置里的 `db-pre-request`）：账号已被删除，或令牌早于最近一次改密码/重置密码，
  就回 401，网页回到登录框。改自己的密码时网页会拿到新令牌，其他设备会退出登录。
- 没有令牌或令牌无效 → 401；账号或密码错 → 403；同一 IP 一分钟内登录/注册太多次 → 429。
- 不登录也能看原版单位、做卡并导出；在线卡库、自制专精和账号管理页要登录。
- 角色：
  - `superadmin`（超级管理员）：账号 `admin`。能看到并删除所有卡片和专精，能删除账号、重置密码、把别人设为管理员或成员。
    这个角色网页上改不了，也删不掉（没有超级管理员时，`ba-recard-set-password` 设密码的账号会自动成为超级管理员）。
  - `admin`（管理员）：能建团队，管理自己建的团队（改名、加人、移人、删除团队）。
  - `member`（成员）：新注册的账号。
- 数据隔离：每张卡片和每个专精属于做它的人（`created_by`），可以放进一个团队（`team_id`）。数据库的行级权限只让一个账号看到
  自己做的、自己所在团队的，以及（超级管理员）全部的。团队里的东西团队成员都能看和改；删除或移出团队只允许作者、该团队的管理者和超级管理员。
  2026-11-30 之前的 75 张卡和 6 个专精都放进了团队「原共享卡库」，当时的 5 个账号都在里面。
- 删除团队时，团队里的卡片和专精回到各自作者的个人空间，不会被删除。删除账号时，它放在团队里的东西转给超级管理员；
  它个人空间里的东西可以选择一起转给超级管理员，或一起删除。
- 卡片的作者（`author`/`created_by`）和最后修改人（`editor`/`updated_by`）由服务器按登录的账号自动填写，网页改不了。删卡时它也会自动从各专精里移除。
- 只有 `https://tsumugimirai.github.io` 和本机开发用的 `http://localhost:5173` 的网页能跨域调用（CORS）。

## 常用操作（在本机 PowerShell 里运行）

平时改自己的密码在网页「账户设置」里改就行，忘了密码可以找超级管理员在「账号管理」里重置。超级管理员自己登不进去时，
用服务器上的工具设密码（会让所有人重新登录）；默认账号是 `admin`，后面加名字则是另一个账号：

```powershell
ssh -t personal-server sudo ba-recard-set-password
```

看服务状态和最近的日志：

```powershell
ssh personal-server "systemctl status ba-recard-api --no-pager; sudo journalctl -u ba-recard-api -n 30 --no-pager"
```

马上备份一次：

```powershell
ssh personal-server sudo ba-recard-backup
```

## 更新或重新安装

把这个文件夹（首次安装时再加上 PostgREST 的 `postgrest-v16.6-linux-static-x86-64.tar.xz`）复制到服务器，
再运行 `install.sh`。重复运行会保留数据和现有密钥；nginx 改动先经 `nginx -t` 检查，不通过就自动还原，
现有网站不受影响。要是以后站点配置被重写、丢了那行 `include`，再运行一次也会加回来。

```powershell
scp -r server personal-server:/tmp/ba-recard-setup
```

```powershell
ssh personal-server "cd /tmp/ba-recard-setup && sudo ./install.sh"
```

## 从备份恢复

备份文件自带建库语句。在服务器上（`ssh personal-server`）：

```sh
sudo systemctl stop ba-recard-api
sudo -u postgres dropdb ba_recard
gunzip -c /var/backups/ba-recard/ba_recard-<时间>.sql.gz | sudo -u postgres psql -d postgres
sudo systemctl start ba-recard-api
```

## 迁移记录

2026-11-26 从原来的 Supabase 项目（`qcfpkkwvzqzvmemzmhzs`，悉尼）复制了 30 张卡和 6 个专精，
id、版本号和时间都原样保留。网页不再使用 Supabase；确认新服务器没问题后，可以在 Supabase 后台暂停或删除那个项目。

2026-11-30 账号改为开放注册（取消邀请码），加入超级管理员、团队和数据隔离；当时的卡片和专精全部放进团队「原共享卡库」，
版本号和修改时间保持不变。
