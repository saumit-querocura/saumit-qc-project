# Rebuild agram-relay-oracle.zip (the file uploaded to Oracle Resource Manager) after changing the stack.
# Stored without compression so the server tests can check it matches these files.
import os, zipfile
here = os.path.dirname(os.path.abspath(__file__))
with zipfile.ZipFile(os.path.join(here, 'agram-relay-oracle.zip'), 'w', zipfile.ZIP_STORED) as z:
    for f in ['main.tf', 'variables.tf', 'outputs.tf', 'relay-setup.sh']:
        info = zipfile.ZipInfo(f, date_time=(2026, 1, 1, 0, 0, 0))
        info.external_attr = 0o644 << 16
        z.writestr(info, open(os.path.join(here, f), 'rb').read())
