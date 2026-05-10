@echo off
ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null root@localhost -p 6262 "echo 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKeRNjfjb68dKc6Tae/b/nHgScGBWDood2iI62gvci9x admin@knot-10001' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys && echo KEY_DONE"
