"""Check workflow syntax and failure paths with synthetic data only. Requires PyYAML, Bash, Node, OpenSSL."""
import json, os, secrets, subprocess, tempfile
from pathlib import Path
import yaml
for f in Path('.github/workflows').glob('*.yml'):
    for job in yaml.safe_load(f.read_text())['jobs'].values():
        for step in job['steps']:
            if 'run' in step: subprocess.run(['bash','-n'],input=step['run'],text=True,check=True)
    print(f,'syntax OK')
steps={s.get('name'):s.get('run') for s in yaml.safe_load(Path('.github/workflows/jobs.yml').read_text())['jobs']['run']['steps']}
with tempfile.TemporaryDirectory() as d:
    f=Path(d)/'backup.json'
    out=Path(d)/'output'
    env=dict(os.environ,RUNNER_TEMP=d,GITHUB_OUTPUT=str(out),EVENT='schedule',SCHEDULE='17 3 * * *',HAS_BACKUP_PASSPHRASE='false',BACKUP_PASSPHRASE=secrets.token_hex(24))
    def run(name,ok):
        out.write_text('')
        p=subprocess.run(['bash','-e','-o','pipefail','-c',steps[name]],env=env,capture_output=True)
        assert (p.returncode==0)==ok,name
        return out.read_text()
    # A missing secret is a warning (the run is skipped), not a failed run every six hours.
    run('Check the service-account secret',True)
    assert run('Choose tasks',True)=='requested=true\nlist=match audit news-impact\n'
    run('Require backup configuration for requested exports',False)
    env['SCHEDULE']='41 */6 * * *'
    assert run('Choose tasks',True)=='list=match audit\n'
    env.update(EVENT='workflow_dispatch',REQUESTED='backup',HAS_BACKUP_PASSPHRASE='true')
    assert run('Choose tasks',True)=='requested=true\nlist=backup\n'
    for s in ['', '{}','invalid']:
        f.write_text(s)
        run('Encrypt the backup',False)
    raw=json.dumps(dict(users=[],orders=[],trades=[],audit=[],version=1,market={},exportedAt=12345)).encode()
    f.write_bytes(raw)
    assert run('Encrypt the backup',True)=='done=true\n'
    assert not f.exists()
    decoded=subprocess.check_output(['openssl','enc','-d','-aes-256-cbc','-pbkdf2','-iter','600000','-in',str(f)+'.enc','-pass','env:BACKUP_PASSPHRASE'],env=env)
    assert raw==decoded
    run('Remove any unencrypted export',True)
    assert not Path(str(f)+'.enc').exists()
print('PASS scheduled and manual task selection, missing credentials, invalid exports, synthetic encryption round trip and cleanup')
