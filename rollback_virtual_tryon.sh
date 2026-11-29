#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CHECKPOINT_DIR="$SCRIPT_DIR/checkpoints/pre_virtual_tryon_20261029"

echo "Restoring local files from $CHECKPOINT_DIR..."
cp -p "$CHECKPOINT_DIR"/* "$SCRIPT_DIR/"

echo "Restoring remote development and production servers from /var/www/backups/pre_virtual_tryon_20261029..."
ssh -i ~/.ssh/id_ed25519 ubuntu@13.232.68.20 "
sudo cp -p /var/www/backups/pre_virtual_tryon_20261029/dev/* /var/www/soreva-development/ && \
sudo cp -p /var/www/backups/pre_virtual_tryon_20261029/prod/* /var/www/soreva-production/ && \
sudo chown -R ubuntu:www-data /var/www/soreva-development /var/www/soreva-production && \
sudo systemctl restart soreva-development.service soreva-production.service
"

echo "Rollback complete! Both local workspace and live servers (dev.soreva.in & soreva.in) are restored to pre_virtual_tryon_20261029."
