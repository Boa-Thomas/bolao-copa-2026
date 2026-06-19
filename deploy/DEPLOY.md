# Deploy — LXC no Proxmox + Tailscale

App Node.js (Express + SQLite) servindo o frontend e a API no mesmo processo.
Estratégia: rodar como serviço `systemd` dentro de uma LXC Debian e expor na
sua tailnet com `tailscale serve` (HTTPS, sem abrir portas para a internet).

---

## 1. Criar a LXC (no host Proxmox)

Use um template Debian 12. Exemplo via shell do host (ajuste storage/rede):

```bash
pct create 110 local:vztmpl/debian-12-standard_12.7-1_amd64.tar.zst \
  --hostname bolao \
  --cores 1 --memory 512 --swap 512 \
  --rootfs local-lvm:4 \
  --net0 name=eth0,bridge=vmbr0,ip=dhcp \
  --unprivileged 1 --features nesting=1 \
  --onboot 1
pct start 110
pct enter 110
```

> **Tailscale em LXC unprivileged:** precisa do device `/dev/net/tun`. Se o
> `tailscale up` reclamar de TUN, ou habilite o tun na config da LXC (no host:
> adicione em `/etc/pve/lxc/110.conf`):
> ```
> lxc.cgroup2.devices.allow: c 10:200 rwm
> lxc.mount.entry: /dev/net/tun dev/net/tun none bind,create=file
> ```
> e reinicie a LXC; **ou** use o modo userspace (passo 2, alternativa).

## 2. Instalar e conectar o Tailscale (dentro da LXC)

```bash
curl -fsSL https://tailscale.com/install.sh | sh
tailscale up
```

- **Alternativa userspace** (se não quiser mexer no TUN):
  edite `/etc/default/tailscaled` com `FLAGS="--tun=userspace-networking"`,
  `systemctl restart tailscaled` e rode `tailscale up`. O `tailscale serve`
  funciona normalmente nesse modo.

Anote o nome MagicDNS da máquina (ex.: `bolao.SEU-TAILNET.ts.net`).

## 3. Subir a aplicação

Copie o projeto para a LXC (escolha um):

```bash
# opção A: git
apt-get update && apt-get install -y git
git clone <url-do-repo> /tmp/bolao && cd /tmp/bolao

# opção B: rsync/scp a partir da sua máquina
#   rsync -a --exclude node_modules ./bolao/ root@<ip-da-lxc>:/tmp/bolao/
```

Rode o instalador (instala Node 20, cria usuário `bolao`, copia para
`/opt/bolao`, instala deps, gera `.env` com `ADMIN_TOKEN` e sobe o systemd):

```bash
cd /tmp/bolao
sudo bash deploy/setup.sh
```

Ao final ele imprime o `ADMIN_TOKEN` gerado. **Guarde-o** (também fica em
`/opt/bolao/.env`).

## 4. Expor na tailnet (HTTPS)

```bash
tailscale serve --bg 3000
tailscale serve status
```

Pronto — acesse de qualquer dispositivo logado na sua tailnet:

- Bolão:  `https://bolao.SEU-TAILNET.ts.net/`
- Admin:  `https://bolao.SEU-TAILNET.ts.net/admin.html`

> Mantemos `HOST=127.0.0.1` no `.env`: o app só escuta em localhost e quem expõe
> é o `tailscale serve`. Nada fica acessível fora da tailnet.
> **Não** use `tailscale funnel` a menos que queira deixar público na internet.

## 5. Lançar resultados (organizador)

Abra `/admin.html`, cole o `ADMIN_TOKEN`, preencha o placar final de cada jogo
e clique em **Salvar resultado**. O ranking recalcula sozinho
(placar exato = 10 pts, acertou o vencedor = 5 pts — configurável no `.env`).

## 6. Atualizar a tabela de jogos

As partidas vêm de `data/matches.seed.json`. Para atualizar:

```bash
# edite/substitua o arquivo, depois:
sudo -u bolao bash -c 'cd /opt/bolao && npm run seed'
sudo systemctl restart bolao   # opcional; o seed também roda no boot
```

O re-seed faz *upsert* por `id` e **preserva os resultados já lançados**.

## 7. Operação

```bash
systemctl status bolao           # estado
journalctl -u bolao -f           # logs ao vivo
systemctl restart bolao          # reiniciar

# Backup do banco (SQLite) — copie a tríade db/-wal/-shm com o serviço parado,
# ou use o backup online do sqlite:
sqlite3 /opt/bolao/data/bolao.db ".backup '/root/bolao-backup.db'"
```

## Troubleshooting

| Sintoma | Causa provável / solução |
|---|---|
| `tailscale up` falha por TUN | Habilite `/dev/net/tun` na LXC (passo 1) ou use userspace (passo 2). |
| `better-sqlite3` erro de build | O `setup.sh` instala `python3 make g++`. Garanta acesso à internet no `npm`. |
| 502/timeout no `serve` | Confira `systemctl status bolao` e se a porta no `.env` bate com a do `serve`. |
| Esqueci o admin token | `grep ADMIN_TOKEN /opt/bolao/.env` (ou troque o valor e `systemctl restart bolao`). |
| Página abre mas sem bandeiras | As bandeiras vêm de `flagcdn.com`; o dispositivo cliente precisa de internet. |
