"""Render the campaign's code-native social artwork. No stock or generated photo."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parent
image = Image.new('RGB', (1200, 630), '#18342f')
draw = ImageDraw.Draw(image)
font_root = Path('C:/Windows/Fonts')
def font(name, size):
    return ImageFont.truetype(str(font_root / name), size)

draw.rectangle((35, 35, 1165, 595), outline='#587261', width=1)
draw.text((65, 64), 'getech', font=font('arialbd.ttf', 37), fill='#f2f1e9')
draw.line((210, 94, 235, 69), fill='#ed632b', width=3)
draw.line((217, 69, 235, 69, 235, 87), fill='#ed632b', width=3)
draw.text((65, 127), 'FOR SPECIALIST CONTRACTORS', font=font('arial.ttf', 13), fill='#c8d4bd', spacing=3)
draw.text((63, 195), 'The job moves.', font=font('georgia.ttf', 74), fill='#f2f1e9')
draw.text((63, 280), 'The paperwork', font=font('georgia.ttf', 74), fill='#f2f1e9')
draw.text((63, 365), 'should too.', font=font('georgiai.ttf', 74), fill='#c8d4bd')
draw.text((67, 524), 'MANAGED AI + OPERATIONS', font=font('arial.ttf', 15), fill='#f2f1e9')
for i, label in enumerate(['ENQUIRY', 'QUOTE', 'JOB RECORD', 'INVOICE']):
    y = 177 + i * 84
    if i < 3:
        draw.line((863, y + 22, 863, y + 106), fill='#6e8a72', width=2)
    draw.ellipse((849, y, 877, y + 28), fill='#ed632b' if i == 1 else '#c8d4bd')
    draw.text((898, y + 2), label, font=font('arial.ttf', 16), fill='#f2f1e9')
draw.text((817, 524), 'contractors.getech.dev', font=font('arial.ttf', 18), fill='#c8d4bd')
image.save(root / 'public' / 'social.png', optimize=True)
print('Created social.png, 1200 x 630')
