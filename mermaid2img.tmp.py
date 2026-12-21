# Temporary helper: replace the Nth ```mermaid block in a markdown file with an image line.
# Usage: python3 mermaid2img.tmp.py <file.md> <n (1-based, counted in current file)> <svg-name> <alt text>
import re, sys, os

path, n, svg, alt = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4]
img_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(path))), 'images')
assert os.path.isfile(os.path.join(img_dir, svg)), f'missing image {svg}'

text = open(path, encoding='utf-8').read()
blocks = list(re.finditer(r'^```mermaid\n.*?^```[ \t]*$', text, re.S | re.M))
assert 1 <= n <= len(blocks), f'{path}: only {len(blocks)} mermaid blocks'
b = blocks[n - 1]
text = text[:b.start()] + f'![{alt}](../images/{svg})' + text[b.end():]
open(path, 'w', encoding='utf-8').write(text)
print(f'{os.path.basename(path)}: block {n} -> {svg}')
