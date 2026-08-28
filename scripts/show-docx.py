"""Print a .docx as a reader sees it: each paragraph with its named style.

Written because the memo download is built in the browser, and the only way the
client-facing document had ever been checked was to click Download and open it.
Pair with check-memo-document.mts to see structure changes in one command.
"""
import re
import sys
import zipfile

path = sys.argv[1] if len(sys.argv) > 1 else ".memo-check.docx"
z = zipfile.ZipFile(path)
xml = z.read("word/document.xml").decode("utf-8", "replace")
styles = z.read("word/styles.xml").decode("utf-8", "replace")

print("styles used :", sorted(set(re.findall(r'<w:pStyle w:val="([^"]+)"', xml))))
print("Title/Heading1 defined:",
      'w:styleId="Title"' in styles, "/", 'w:styleId="Heading1"' in styles)
print("footnotes   :", len(re.findall(r"<w:footnoteReference", xml)))
print()
for para in re.findall(r"<w:p\b[^>]*>(.*?)</w:p>", xml, re.S):
    style = re.search(r'<w:pStyle w:val="([^"]+)"', para)
    text = re.sub(r"<[^>]+>", "", "".join(re.findall(r"<w:t[^>]*>(.*?)</w:t>", para, re.S)))
    if text.strip() or style:
        print("  [%s] %s" % ((style.group(1) if style else "-").ljust(9), text[:76]))
