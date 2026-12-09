#!/usr/bin/env bash
# Instalación sin Docker en un contenedor LXC Debian/Ubuntu de Proxmox.
# Uso (como root, dentro de la carpeta del repo):  bash install.sh
set -e

if [ "$(id -u)" -ne 0 ]; then echo "Ejecuta como root"; exit 1; fi

NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0)
if [ -z "$NODE_MAJOR" ] || [ "$NODE_MAJOR" -lt 18 ]; then
  echo "Instalando Node.js 22..."
  apt-get update
  apt-get install -y curl ca-certificates
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

id gympapa >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin gympapa

mkdir -p /opt/gympapa /var/lib/gympapa
cp -r server.js package.json public /opt/gympapa/
chown -R gympapa:gympapa /var/lib/gympapa

cp gympapa.service /etc/systemd/system/gympapa.service
systemctl daemon-reload
systemctl enable --now gympapa
systemctl restart gympapa

IP=$(hostname -I | awk '{print $1}')
echo ""
echo "🍑 Gympapa instalado. Abre: http://$IP:3000"
