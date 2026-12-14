# Publicação da Anilha

Coloca a Anilha no ar numa VM gratuita da Oracle só dela, com domínio próprio, HTTPS pelo Caddy, e-mail pelo Resend e backup cifrado no Cloudflare R2.

```
internet ── 80/443 ──> Caddy (deploy/proxy) ──┬── /       front-end (arquivos estáticos)
                       172.30.0.10            └── /api/*  treino-api:8000 ── rede banco ── Postgres
```

| Arquivo | Para quê |
|---|---|
| `deploy/proxy/` | O Caddy. Sobe **antes** da API, porque cria a rede `proxy`. |
| `deploy/deploy.sh` | Atualiza o código, faz backup, aplica as migrações, sobe a API e, se a configuração mudou, recria o Caddy. |
| `deploy/backup.sh` | Backup cifrado no R2. |
| `deploy/restaurar.sh` | Restaura numa base à parte, para conferir, ou troca o banco em uso. |

Nos comandos, troque `SEU_DOMINIO` e `IP_DA_VM`. No servidor, use sempre `docker compose -f docker-compose.yml`: sem o `-f`, entram os ajustes de desenvolvimento.

## 1. Domínio

1. Registre o domínio. Escolha com calma: trocá-lo depois obriga cada pessoa a reinstalar o app e a ligar o lembrete de novo.
2. No Cloudflare, adicione o domínio no plano Free e troque, no registrador, os servidores DNS pelos que ele indicar.

## 2. VM

Em *Compute → Instances → Create instance*, na região principal da conta:

- **Image:** Canonical Ubuntu 24.04 Minimal.
- **Shape:** `VM.Standard.E2.1.Micro`, com o selo *Always Free-eligible*. Cada conta tem direito a duas.
- **Boot volume:** 50 GB. O limite grátis é de 200 GB somando **todas** as VMs da conta.
- **SSH:** a sua chave pública.
- **IP público:** depois de criar, troque o efêmero por um **Reserved public IP**. Confira no painel se ele aparece sem custo.

No Cloudflare, crie o registro **A**, nome `@`, com o IP da VM e a nuvem **cinza** (*DNS only*). Com a nuvem laranja, o Cloudflare fica na frente do Caddy e todos os visitantes chegam com o IP dele: os limites de login e de cadastro passariam a valer para todo mundo junto.

## 3. Portas

A Oracle tem dois firewalls, e os dois precisam ser abertos.

**No painel**, em *Networking → Virtual Cloud Networks → (a VCN) → Security Lists → Default*, crie regras de *Ingress* com origem `0.0.0.0/0` para TCP 80, TCP 443 e UDP 443. Se a VM usar a mesma VCN de outra que já serve um site, as regras já existem.

**Dentro da VM**, edite `/etc/iptables/rules.v4`:

- depois da linha da porta 22, acrescente:
  ```
  -A INPUT -p tcp -m state --state NEW -m tcp --dport 80 -j ACCEPT
  -A INPUT -p tcp -m state --state NEW -m tcp --dport 443 -j ACCEPT
  -A INPUT -p udp -m udp --dport 443 -j ACCEPT
  ```
- apague `-A FORWARD -j REJECT --reject-with icmp-host-prohibited`, que impede o Docker de entregar o tráfego ao Caddy.

Aplique com `sudo iptables-restore < /etc/iptables/rules.v4`. Faça isto **antes** de instalar o Docker: depois, o comando apagaria as regras dele, e seria preciso rodar `sudo systemctl restart docker`. Não use `ufw`.

## 4. Servidor

**Swap** (obrigatório com 1 GB de memória):

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swap.conf && sudo sysctl -p /etc/sysctl.d/99-swap.conf
```

**Pacotes e fuso:**

```bash
sudo apt update && sudo apt full-upgrade -y
sudo apt install -y nano cron fail2ban unattended-upgrades git age curl ca-certificates
sudo timedatectl set-timezone UTC
sudo dpkg-reconfigure -plow unattended-upgrades
```

**SSH só com chave.** Crie `/etc/ssh/sshd_config.d/10-endurecer.conf`:

```
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
```

Rode `sudo systemctl restart ssh` e, **antes de fechar esta sessão**, confirme num outro terminal que você ainda entra.

**Docker**, pelo [repositório oficial](https://docs.docker.com/engine/install/ubuntu/) (`docker-ce`, `docker-ce-cli`, `containerd.io`, `docker-buildx-plugin`, `docker-compose-plugin`). Depois, `sudo usermod -aG docker ubuntu`, saia e entre de novo.

**rclone**, pelo pacote oficial (o do `apt` é antigo):

```bash
ARQ=$(dpkg --print-architecture)
curl -fLO https://downloads.rclone.org/rclone-current-linux-$ARQ.deb
sudo apt install ./rclone-current-linux-$ARQ.deb && rm rclone-current-linux-$ARQ.deb
```

## 5. Código

```bash
sudo mkdir -p /srv/anilha && sudo chown ubuntu:ubuntu /srv/anilha
git clone https://github.com/rafaeltenorio1/treino-tracker.git /srv/anilha
```

## 6. E-mail (Resend)

1. Em *Domains → Add domain*, informe `SEU_DOMINIO`. O plano grátis aceita até 3 domínios.
2. Copie para o Cloudflare os registros que ele mostrar, com a nuvem cinza.
3. Acrescente o DMARC: tipo TXT, nome `_dmarc`, conteúdo `v=DMARC1; p=quarantine; adkim=s; aspf=s; rua=mailto:SEU_EMAIL`.
4. Com o domínio *Verified*, crie uma **API key** nova, só de envio. Não reaproveite a de outro site: assim dá para cancelar uma sem derrubar o outro.

O limite grátis é de 100 e-mails por dia **na conta inteira**, somando todos os sites. Acima dele, o Resend recusa o envio, e quem se cadastrar fica sem o link de confirmação até pedir outro.

## 7. Configuração

Crie `/srv/anilha/deploy/proxy/.env`:

```
ACME_EMAIL=SEU_EMAIL
ANILHA_DOMINIO=SEU_DOMINIO
```

E gere o `.env` da API na própria VM. Os segredos são criados ali, sem aparecer na tela:

```bash
cd /srv/anilha
read -rp 'Domínio: ' DOMINIO
read -rsp 'API key do Resend: ' RESEND; echo
(
umask 077
cat > .env <<EOF
POSTGRES_USER=anilha
POSTGRES_PASSWORD=$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')
POSTGRES_DB=anilha

AMBIENTE=producao
PROXIES_CONFIAVEIS=["172.30.0.10"]
COOKIE_SECURE=true
SECRET_KEY=$(python3 -c 'import secrets; print(secrets.token_urlsafe(64))')
CORS_ORIGINS=["https://$DOMINIO"]
FRONT_URL=https://$DOMINIO

SMTP_HOST=smtp.resend.com
SMTP_PORTA=587
SMTP_SEGURANCA=starttls
SMTP_USUARIO=resend
SMTP_SENHA=$RESEND
EMAIL_REMETENTE=Anilha <nao-responda@$DOMINIO>

VAPID_CHAVE_PRIVADA=$(python3 -c 'import base64, os; print(base64.urlsafe_b64encode(os.urandom(32)).rstrip(b"=").decode())')
VAPID_CONTATO=mailto:contato@$DOMINIO
EOF
)
unset RESEND DOMINIO
```

- **Guarde uma cópia do `.env` num gerenciador de senhas.** Trocar a `VAPID_CHAVE_PRIVADA` desliga o lembrete em todos os aparelhos.
- `PROXIES_CONFIAVEIS` é o IP fixo do Caddy. Nunca use a rede inteira nem `*`.
- O `VAPID_CONTATO` vai em cada lembrete para o serviço de notificações do navegador. O endereço é público; se quiser receber algo nele, crie um redirecionamento no Cloudflare.
- A API se recusa a subir com configuração insegura. O motivo aparece em `docker compose -f docker-compose.yml logs api`.

## 8. Backup (R2)

1. No Cloudflare, crie o bucket `anilha-backups`, com uma regra para apagar objetos com mais de 30 dias. Cada backup tem cerca de 30 MB, quase tudo ilustração.
2. Crie um token **Object Read & Write** restrito a esse bucket.
3. Na VM, crie `~/.config/rclone/rclone.conf` com `chmod 600`:
   ```
   [r2]
   type = s3
   provider = Cloudflare
   access_key_id = <Access Key ID>
   secret_access_key = <Secret Access Key>
   endpoint = https://<ACCOUNT_ID>.r2.cloudflarestorage.com
   acl = private
   no_check_bucket = true
   ```
4. **No seu computador**, nunca na VM, gere a chave: `age-keygen -o ~/anilha-backup-chave.txt`. Guarde o arquivo em dois lugares fora do servidor. Sem ele, nenhum backup abre.
5. Na VM, crie `/srv/anilha/deploy/.env` com `chmod 600` e a chave **pública** que o comando mostrou:
   ```
   AGE_DESTINATARIO=age1...
   RCLONE_DESTINO=r2:anilha-backups
   BACKUP_PING_URL=<URL do healthchecks.io, opcional>
   ```

## 9. Primeiro deploy

Na VM:

```bash
cd /srv/anilha/deploy/proxy && docker compose up -d
docker compose logs -f caddy     # espere "certificate obtained successfully" e saia com Ctrl+C
cd /srv/anilha && ./deploy/deploy.sh
```

**Ilustrações.** Ficam fora do Git e entram uma vez só. Na pasta do projeto, no seu computador:

```bash
scp -r .claude/ilustracoes ubuntu@IP_DA_VM:/tmp/ilustracoes
```

Na VM:

```bash
cd /srv/anilha
docker compose -f docker-compose.yml cp /tmp/ilustracoes api:/tmp/ilustracoes
docker compose -f docker-compose.yml exec api python -m scripts.carregar_ilustracoes /tmp/ilustracoes
rm -r /tmp/ilustracoes
```

O resultado esperado é `267 gravadas`.

**Confira:**

- `https://SEU_DOMINIO` abre a tela de entrada, com o cadeado.
- `https://SEU_DOMINIO/api/saude` responde `{"api":"ok","banco":true}`.
- O cadastro envia o e-mail, e o link confirma a conta.
- No celular: instalar, treinar em modo avião, vibração, tela acesa e lembrete. No iPhone, o lembrete só funciona com a Anilha instalada.

**Teste a restauração** logo no primeiro dia. O `scp` roda no seu computador, o resto na VM:

```bash
./deploy/backup.sh
scp ~/anilha-backup-chave.txt ubuntu@IP_DA_VM:/tmp/chave.txt
./deploy/restaurar.sh --chave /tmp/chave.txt ultimo
shred -u /tmp/chave.txt
docker compose -f docker-compose.yml exec -T db psql -U anilha -d postgres -c "DROP DATABASE anilha_restauracao;"
```

## 10. Rotina

**Backup diário**, às 03:00 de Brasília. Em `crontab -e`:

```
0 6 * * * /srv/anilha/deploy/backup.sh >> /home/ubuntu/backup.log 2>&1
```

**Avisos de problema:** no healthchecks.io, um *check* de 1 dia com 2 horas de tolerância, com a URL em `BACKUP_PING_URL`. No UptimeRobot, um monitor *Keyword* em `https://SEU_DOMINIO/api/saude`, procurando `"banco":true`.

| Quando | O quê |
|---|---|
| A cada atualização | Envie a `main` ao GitHub e rode `./deploy/deploy.sh` na VM. |
| Todo mês | Teste de restauração, `df -h`, `free -h` e a fatura da Oracle, que deve ser zero. |

**Remover ou renomear uma coluna** pede dois deploys: primeiro o código para de usá-la, depois a migração a remove. Por alguns segundos, a API antiga roda com o banco já migrado.

**Mudar de servidor:** repita os passos 2 a 5 na VM nova, copie os três `.env` e o `rclone.conf`, suba o proxy, rode o `deploy.sh`, restaure com `./deploy/restaurar.sh --chave <chave> --substituir ultimo` e aponte o registro A para o novo IP. Com o mesmo domínio e os mesmos `.env`, ninguém precisa reinstalar nada.
