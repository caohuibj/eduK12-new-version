/** Project-selected simplified Chinese characters and words. Pinyin is examiner rubric only. */
export type GradeBand = 'g1-2' | 'g3-4' | 'g5-6'
export type Form = 'A' | 'B'
export type Card = { id:string; text:string; kind:'character'|'word'; readings:string[] }
export const gradeNames:Record<GradeBand,string>={'g1-2':'小学一至二年级','g3-4':'小学三至四年级','g5-6':'小学五至六年级'}
export const cards:Record<GradeBand,Record<Form,Card[]>> = {
  "g1-2": {
    "A": [
      {"id": "g1-2A01", "text": "山", "kind": "character", "readings": ["shān"]},
      {"id": "g1-2A02", "text": "灯", "kind": "character", "readings": ["dēng"]},
      {"id": "g1-2A03", "text": "米", "kind": "character", "readings": ["mǐ"]},
      {"id": "g1-2A04", "text": "牛", "kind": "character", "readings": ["niú"]},
      {"id": "g1-2A05", "text": "桥", "kind": "character", "readings": ["qiáo"]},
      {"id": "g1-2A06", "text": "门", "kind": "character", "readings": ["mén"]},
      {"id": "g1-2A07", "text": "森林", "kind": "word", "readings": ["sēn lín"]},
      {"id": "g1-2A08", "text": "西瓜", "kind": "word", "readings": ["xī guā"]},
      {"id": "g1-2A09", "text": "风车", "kind": "word", "readings": ["fēng chē"]},
      {"id": "g1-2A10", "text": "雨伞", "kind": "word", "readings": ["yǔ sǎn", "yú sǎn"]},
      {"id": "g1-2A11", "text": "河流", "kind": "word", "readings": ["hé liú"]},
      {"id": "g1-2A12", "text": "书包", "kind": "word", "readings": ["shū bāo"]}
    ],
    "B": [
      {"id": "g1-2B01", "text": "竹", "kind": "character", "readings": ["zhú"]},
      {"id": "g1-2B02", "text": "书", "kind": "character", "readings": ["shū"]},
      {"id": "g1-2B03", "text": "火", "kind": "character", "readings": ["huǒ"]},
      {"id": "g1-2B04", "text": "瓜", "kind": "character", "readings": ["guā"]},
      {"id": "g1-2B05", "text": "桃", "kind": "character", "readings": ["táo"]},
      {"id": "g1-2B06", "text": "猫", "kind": "character", "readings": ["māo"]},
      {"id": "g1-2B07", "text": "冬天", "kind": "word", "readings": ["dōng tiān"]},
      {"id": "g1-2B08", "text": "池塘", "kind": "word", "readings": ["chí táng"]},
      {"id": "g1-2B09", "text": "白云", "kind": "word", "readings": ["bái yún"]},
      {"id": "g1-2B10", "text": "粉笔", "kind": "word", "readings": ["fěn bǐ", "fén bǐ"]},
      {"id": "g1-2B11", "text": "草地", "kind": "word", "readings": ["cǎo dì"]},
      {"id": "g1-2B12", "text": "秋风", "kind": "word", "readings": ["qiū fēng"]}
    ]
  },
  "g3-4": {
    "A": [
      {"id": "g3-4A01", "text": "岩", "kind": "character", "readings": ["yán"]},
      {"id": "g3-4A02", "text": "港", "kind": "character", "readings": ["gǎng"]},
      {"id": "g3-4A03", "text": "峰", "kind": "character", "readings": ["fēng"]},
      {"id": "g3-4A04", "text": "粮", "kind": "character", "readings": ["liáng"]},
      {"id": "g3-4A05", "text": "筐", "kind": "character", "readings": ["kuāng"]},
      {"id": "g3-4A06", "text": "航", "kind": "character", "readings": ["háng"]},
      {"id": "g3-4A07", "text": "窗帘", "kind": "word", "readings": ["chuāng lián"]},
      {"id": "g3-4A08", "text": "倒影", "kind": "word", "readings": ["dào yǐng"]},
      {"id": "g3-4A09", "text": "清晨", "kind": "word", "readings": ["qīng chén"]},
      {"id": "g3-4A10", "text": "航线", "kind": "word", "readings": ["háng xiàn"]},
      {"id": "g3-4A11", "text": "整理", "kind": "word", "readings": ["zhěng lǐ", "zhéng lǐ"]},
      {"id": "g3-4A12", "text": "牧场", "kind": "word", "readings": ["mù chǎng"]}
    ],
    "B": [
      {"id": "g3-4B01", "text": "棚", "kind": "character", "readings": ["péng"]},
      {"id": "g3-4B02", "text": "铜", "kind": "character", "readings": ["tóng"]},
      {"id": "g3-4B03", "text": "棉", "kind": "character", "readings": ["mián"]},
      {"id": "g3-4B04", "text": "潭", "kind": "character", "readings": ["tán"]},
      {"id": "g3-4B05", "text": "溪", "kind": "character", "readings": ["xī"]},
      {"id": "g3-4B06", "text": "箱", "kind": "character", "readings": ["xiāng"]},
      {"id": "g3-4B07", "text": "斜坡", "kind": "word", "readings": ["xié pō"]},
      {"id": "g3-4B08", "text": "行走", "kind": "word", "readings": ["xíng zǒu"]},
      {"id": "g3-4B09", "text": "边缘", "kind": "word", "readings": ["biān yuán"]},
      {"id": "g3-4B10", "text": "岸边", "kind": "word", "readings": ["àn biān"]},
      {"id": "g3-4B11", "text": "展览", "kind": "word", "readings": ["zhǎn lǎn", "zhán lǎn"]},
      {"id": "g3-4B12", "text": "凉亭", "kind": "word", "readings": ["liáng tíng"]}
    ]
  },
  "g5-6": {
    "A": [
      {"id": "g5-6A01", "text": "渠", "kind": "character", "readings": ["qú"]},
      {"id": "g5-6A02", "text": "酿", "kind": "character", "readings": ["niàng"]},
      {"id": "g5-6A03", "text": "磁", "kind": "character", "readings": ["cí"]},
      {"id": "g5-6A04", "text": "澄澈", "kind": "word", "readings": ["chéng chè"]},
      {"id": "g5-6A05", "text": "藤", "kind": "character", "readings": ["téng"]},
      {"id": "g5-6A06", "text": "棱角", "kind": "word", "readings": ["léng jiǎo"]},
      {"id": "g5-6A07", "text": "隧", "kind": "character", "readings": ["suì"]},
      {"id": "g5-6A08", "text": "徽", "kind": "character", "readings": ["huī"]},
      {"id": "g5-6A09", "text": "勘察", "kind": "word", "readings": ["kān chá"]},
      {"id": "g5-6A10", "text": "轨迹", "kind": "word", "readings": ["guǐ jì"]},
      {"id": "g5-6A11", "text": "检索", "kind": "word", "readings": ["jiǎn suǒ", "jián suǒ"]},
      {"id": "g5-6A12", "text": "凝聚", "kind": "word", "readings": ["níng jù"]}
    ],
    "B": [
      {"id": "g5-6B01", "text": "礁", "kind": "character", "readings": ["jiāo"]},
      {"id": "g5-6B02", "text": "舷", "kind": "character", "readings": ["xián"]},
      {"id": "g5-6B03", "text": "弧", "kind": "character", "readings": ["hú"]},
      {"id": "g5-6B04", "text": "调度", "kind": "word", "readings": ["diào dù"]},
      {"id": "g5-6B05", "text": "釉", "kind": "character", "readings": ["yòu"]},
      {"id": "g5-6B06", "text": "屏障", "kind": "word", "readings": ["píng zhàng"]},
      {"id": "g5-6B07", "text": "涡流", "kind": "word", "readings": ["wō liú"]},
      {"id": "g5-6B08", "text": "巍", "kind": "character", "readings": ["wēi"]},
      {"id": "g5-6B09", "text": "矩", "kind": "character", "readings": ["jǔ"]},
      {"id": "g5-6B10", "text": "勘探", "kind": "word", "readings": ["kān tàn"]},
      {"id": "g5-6B11", "text": "演绎", "kind": "word", "readings": ["yǎn yì"]},
      {"id": "g5-6B12", "text": "推敲", "kind": "word", "readings": ["tuī qiāo"]}
    ]
  }
}
export const practices:Record<GradeBand,Card[]> = {
  "g1-2": [
    {"id": "g1-2P01", "text": "木", "kind": "character", "readings": ["mù"]},
    {"id": "g1-2P02", "text": "花园", "kind": "word", "readings": ["huā yuán"]}
  ],
  "g3-4": [
    {"id": "g3-4P01", "text": "苗", "kind": "character", "readings": ["miáo"]},
    {"id": "g3-4P02", "text": "水面", "kind": "word", "readings": ["shuǐ miàn"]}
  ],
  "g5-6": [
    {"id": "g5-6P01", "text": "帆", "kind": "character", "readings": ["fān"]},
    {"id": "g5-6P02", "text": "航程", "kind": "word", "readings": ["háng chéng"]}
  ]
}
