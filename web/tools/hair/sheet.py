"""python3 tools/hair/sheet.py out.png a.png b.png ... : side by side, for looking"""
import sys; from PIL import Image
im=[Image.open(f).convert('RGB') for f in sys.argv[2:]]; h=min(i.height for i in im); im=[i.resize((round(i.width*h/i.height),h),Image.LANCZOS) for i in im]
o=Image.new('RGB',(sum(i.width for i in im),h)); x=0
for i in im: o.paste(i,(x,0)); x+=i.width
o.save(sys.argv[1])
