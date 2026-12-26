# 商品图「主体保全」版的兜底抠图：Vision 抠不出镂空时，用 rembg（u2net / isnet）再试。
# 用法：<venv>/bin/python rembg_mask.py <原片.jpg> <x> <y> <w> <h> <输出前缀> [模型=isnet-general-use] [alpha_matting=0]
#   写 <前缀>-rgba.png（原像素 + alpha）和 <前缀>-mask.png（灰度掩膜）。venv 放仓库外，见 README。
import sys

from PIL import Image
from rembg import new_session, remove

src = Image.open(sys.argv[1]).convert("RGB")
x, y, w, h = map(int, sys.argv[2:6])
prefix = sys.argv[6]
model = sys.argv[7] if len(sys.argv) > 7 else "isnet-general-use"
matting = len(sys.argv) > 8 and sys.argv[8] == "1"

crop = src.crop((x, y, x + w, y + h))
session = new_session(model)
kwargs = {}
if matting:
    kwargs = dict(alpha_matting=True, alpha_matting_foreground_threshold=240, alpha_matting_background_threshold=10, alpha_matting_erode_size=10)
rgba = remove(crop, session=session, **kwargs)
rgba.save(f"{prefix}-rgba.png")
remove(crop, session=session, only_mask=True).save(f"{prefix}-mask.png")
print(f"ok {prefix} model={model} matting={matting}")
