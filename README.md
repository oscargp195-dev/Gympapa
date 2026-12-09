# 🍑 Gympapa

App de gimnasio sencilla para Papá.

- **Pantalla principal:** "A entrenar Papá", botón **Entrenar** y un calendario (desde diciembre de 2026) donde cada día entrenado se tapa con un 🍑.
- **Mis entrenos:** lista de entrenos con sus ejercicios. Se añaden importando un **CSV**. Botón "Hoy he entrenado 🍑" para marcar el día rápidamente.
- **Entrenar:** al pulsar *Empezar* en un entreno se abre un ejercicio por pantalla. Cada serie va en una fila con sus **repes** y **kg** (admite decimales como `62,5`). Botón **+ Añadir serie**, **desliza una serie a la izquierda para borrarla** y **Siguiente ejercicio** abajo. En gris se ven las repes de la última vez. Al apuntar, el día se marca solo con 🍑. Si se cierra la app a mitad, al volver se continúa donde estaba.
- Los datos se guardan en el servidor (archivo `db.json`), así que se ven igual desde el móvil y desde el ordenador.
- Se puede añadir a la pantalla de inicio del móvil como si fuera una app.

No necesita base de datos ni `npm install`: solo Node.js (o Docker).

---

## Instalación en Proxmox

### Opción A: con Docker (recomendada)

En una VM o LXC que tenga Docker:

```bash
git clone https://github.com/oscargp195-dev/Gympapa.git
cd Gympapa
docker compose up -d --build
```

Abre `http://IP-DEL-SERVIDOR:3000`.

> Si usas un LXC con Docker, activa en Proxmox: *Opciones → Características → nesting* (y `keyctl` si es un contenedor sin privilegios).

Los datos se guardan en el volumen `gympapa-data`, así que no se pierden al actualizar.

**Actualizar:**

```bash
cd Gympapa
git pull
docker compose up -d --build
```

### Opción B: sin Docker (LXC Debian/Ubuntu)

Dentro del contenedor, como `root`:

```bash
apt-get update && apt-get install -y git
git clone https://github.com/oscargp195-dev/Gympapa.git
cd Gympapa
bash install.sh
```

El script instala Node.js si hace falta, copia la app a `/opt/gympapa`, guarda los datos en `/var/lib/gympapa` y crea el servicio `gympapa` que arranca solo con el sistema.

**Actualizar:** `cd Gympapa && git pull && bash install.sh`

**Ver logs:** `journalctl -u gympapa -f`

### Cambiar el puerto

- Docker: en `docker-compose.yml` cambia `"3000:3000"` por `"8080:3000"` (por ejemplo).
- Sin Docker: cambia `PORT=3000` en `/etc/systemd/system/gympapa.service` y ejecuta `systemctl daemon-reload && systemctl restart gympapa`.

---

## Acceso desde cualquier parte del mundo (Tailscale)

Con [Tailscale](https://tailscale.com) (gratis) la app se puede usar desde fuera de casa **sin abrir puertos en el router** y sin que nadie más pueda verla.

### 1. Si Gympapa está en un LXC: dar acceso a `/dev/net/tun`

En el **host de Proxmox** (cambia `ID` por el número del contenedor):

```bash
cat >> /etc/pve/lxc/ID.conf <<'EOF'
lxc.cgroup2.devices.allow: c 10:200 rwm
lxc.mount.entry: /dev/net/tun dev/net/tun none bind,create=file
EOF
pct reboot ID
```

En una VM este paso no hace falta.

### 2. Instalar Tailscale en el servidor

Dentro de la VM o LXC donde corre Gympapa, en la carpeta del repo:

```bash
bash tailscale.sh
```

La primera vez muestra un enlace: ábrelo e inicia sesión con tu cuenta de Tailscale. Al final te da la dirección de la app, algo como:

```
https://gympapa.tu-red.ts.net
```

> Si la dirección `https://` no carga, entra en <https://login.tailscale.com/admin/dns>, activa **HTTPS Certificates** y ejecuta otra vez `tailscale serve --bg 3000`.

### 3. El móvil de Papá

1. Instala la app **Tailscale** (App Store / Google Play).
2. Inicia sesión. Hay dos formas:
   - **Con tu misma cuenta** (lo más fácil).
   - **Con su propia cuenta:** en <https://login.tailscale.com/admin/machines>, en la máquina `gympapa` pulsa **⋯ → Share** y envíale la invitación.
3. Con Tailscale activado, abre `https://gympapa.tu-red.ts.net` en el navegador y usa **Añadir a pantalla de inicio** para tenerla como una app.

---

## Formato del CSV

Primera fila con las columnas (el orden da igual, se acepta separador `,` o `;`):

| entreno | ejercicio | series | repeticiones | peso | notas |
|---|---|---|---|---|---|
| Día 1 - Pecho y tríceps | Press banca | 4 | 10 | 60 | Descanso 90 s |
| Día 1 - Pecho y tríceps | Fondos | 3 | 10 | | Peso corporal |
| Día 3 - Pierna | Sentadilla | 4 | 8 | 80 | |

- Las filas con el mismo **entreno** se agrupan en una misma tarjeta.
- Solo **ejercicio** es obligatorio.
- Hay una plantilla en la app (botón *Descargar plantilla*) y en [`public/ejemplo-entrenos.csv`](public/ejemplo-entrenos.csv).
- Si importas un entreno con un nombre que ya existe, la app pregunta si quieres sustituirlo.

---

## Copia de seguridad

Todo está en un único archivo `db.json`:

- Docker: `docker cp gympapa:/data/db.json ./backup-gympapa.json`
- Sin Docker: `cp /var/lib/gympapa/db.json ./backup-gympapa.json`

## Probar en local

```bash
node server.js
```

y abre `http://localhost:3000`.
