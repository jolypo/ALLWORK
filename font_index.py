"""Refresh font names and supported weights. No user files are transmitted."""
from pathlib import Path
import sys,subprocess,json
data=Path(sys.argv[1]).read_bytes() if len(sys.argv)>1 else subprocess.check_output(['curl','-fsSL','--max-time','45','https://fonts.google.com/metadata/fonts'])
root=Path(__file__).resolve().parent/'public'/'fonts'
local={v['name'] for v in json.loads((root/'catalog.json').read_text())}
index={}
for row in json.loads(data)['familyMetadataList']:
 name=row['family']
 choices=[int(s) for s in row['fonts'] if s.isdigit()]
 if name in local:continue
 if not choices:choices=[400]
 weights=[min(choices,key=lambda w:abs(w-target)) for target in (400,700)]
 index[name]=[weights[0],weights[1],int('arabic' in row['subsets'])]
assert len(index)>1500
(root/'online.json').write_text(json.dumps(index,ensure_ascii=False))
print(len(index),len(local))
