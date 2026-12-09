#!/usr/bin/env bash
# Da acceso a Gympapa desde cualquier parte del mundo con Tailscale.
# Ejecutar como root en la misma máquina (VM o LXC) donde corre Gympapa:
#   bash tailscale.sh
# Opcional: puerto distinto al 3000 ->  PORT=8080 bash tailscale.sh
set -e
PORT="${PORT:-3000}"

if [ "$(id -u)" -ne 0 ]; then echo "Ejecuta como root"; exit 1; fi

# En un LXC de Proxmox hace falta /dev/net/tun (ver README)
if [ ! -c /dev/net/tun ]; then
  echo "❌ Falta /dev/net/tun. Si es un LXC de Proxmox, añade en el HOST, en /etc/pve/lxc/<ID>.conf:"
  echo "     lxc.cgroup2.devices.allow: c 10:200 rwm"
  echo "     lxc.mount.entry: /dev/net/tun dev/net/tun none bind,create=file"
  echo "   Reinicia el contenedor y vuelve a ejecutar este script."
  exit 1
fi

if ! command -v tailscale >/dev/null 2>&1; then
  echo "Instalando Tailscale..."
  command -v curl >/dev/null 2>&1 || (apt-get update && apt-get install -y curl ca-certificates)
  curl -fsSL https://tailscale.com/install.sh | sh
fi

systemctl enable --now tailscaled

# Inicia sesión (te mostrará un enlace para abrir en el navegador la primera vez)
tailscale up --hostname=gympapa

# Publica la app con HTTPS solo dentro de tu red Tailscale
tailscale serve --bg "$PORT"

NAME=$(tailscale status --json | grep -m1 '"DNSName"' | sed 's/.*"DNSName": *"\([^"]*\)\.".*/\1/')
echo ""
echo "🍑 Listo. Desde cualquier dispositivo con Tailscale abre:"
echo "   https://$NAME"
echo ""
echo "Si el enlace https no funciona, activa HTTPS en https://login.tailscale.com/admin/dns"
echo "y vuelve a ejecutar:  tailscale serve --bg $PORT"
