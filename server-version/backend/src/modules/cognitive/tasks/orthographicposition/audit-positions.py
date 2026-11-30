"""Check binary top-level positions against the pinned CJKVI IDS file (no network)."""
from collections import defaultdict
from hashlib import sha256
from pathlib import Path
import re
import sys

source = Path(sys.argv[1])
assert sha256(source.read_bytes()).hexdigest() == 'bfc70a8c09f9f5616ebf0543bd6681e67314e9f7ae2307e5ae8c6f15bdc5c6a6'
positions = defaultdict(lambda: defaultdict(set))
def parse(text, i):
    char = text[i]
    i += 1
    children = 3 if char in '⿲⿳' else 2 if char in '⿰⿱⿴⿵⿶⿷⿸⿹⿺⿻' else 0
    for _ in range(children):
        _, i = parse(text, i)
    return char, i

seen = 0
for line in source.read_text().splitlines():
    fields = line.split('\t')
    if len(fields) < 3: continue
    char = fields[1]
    try:
        if len(char) != 1 or not 0x4e00 <= ord(char) <= 0x9fff or len(char.encode('gb2312')) != 2: continue
    except UnicodeEncodeError:
        continue
    seen += 1
    for field in fields[2:]:
        if '[' in field and 'G' not in field.rsplit('[', 1)[1]: continue
        expression = re.sub(r'&[^;]+;', '◌', field.split('[')[0])
        if expression[:1] not in ('⿰','⿱'): continue
        index = 1
        for side in ('左右' if expression[0]=='⿰' else '上下'):
            part, index = parse(expression, index)
            positions[part][side].add(char)
assert seen == 6763
for part, usual, other, count in [('氵','左','右',347),('忄','左','右',127),('刂','右','左',55),('卩','右','左',6),
                                  ('宀','上','下',56),('艹','上','下',317),('灬','下','上',21),('皿','下','上',21)]:
    assert len(positions[part][usual]) == count and not positions[part][other]
    print(part, usual, count, other, 0)
