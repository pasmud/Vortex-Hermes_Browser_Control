#!/bin/bash
# setup_key.sh - pipe this into SSH to set up key-based auth
echo 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKeRNjfjb68dKc6Tae/b/nHgScGBWDood2iI62gvci9x admin@knot-10001' >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
echo "KEY_INSTALLED"
