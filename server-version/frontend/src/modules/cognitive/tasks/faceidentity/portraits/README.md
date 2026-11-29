# 陌生面孔匹配 · 合成面孔 1.0

44 个虚拟几何身份在相同表情、照明和相机条件下分别渲染为正面、左转 28°、右转 28°，共 132 张灰度图。练习和正式身份分池。身份由固定的形态参数确定，无真人照片或姓名。每次会话只给一个身份安排一道正式题。

基础网格与 28 个左右对称或整体形态目标使用 MakeHuman 明确以 CC0 发布的文件，固定版本为 `a8bc2d54ff0ac92e78ff71431b1023eda42bf482`。鼻、下颌、前额、颧骨、眼和嘴的几何变化共同构成身份；灯光、材质、眼色和背景固定。源文件路径及逐文件 SHA-256 见 `sources.json`。[来源与许可](https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/LICENSE.ASSETS.md)

离线制备时按清单下载文件至同一目录，在 Blender 4.3 中运行 `blender -b -t 4 -P render.py -- SOURCES PNG_DIRECTORY`，然后运行 `python encode.py PNG_DIRECTORY .`。成品长宽为 200 × 228，校验值见 `assets.json`。这组材料用于受控的虚拟面孔试测。真人匹配的效度、年级难度及跨人群适用性有待独立验证。
