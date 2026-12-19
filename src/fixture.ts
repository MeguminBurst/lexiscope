import type { Source } from './engine.ts'

// Synthetic field notes for the imaginary Gull Point archive. All names,
// recordings and observations are original examples.
const notes: [string, string][] = [
  [
    '退潮以后，海岸有几种声音？',
    '我们在海岸布下三支麦克风，按潮汐记录声音。退潮时，石缝里的气泡声变得清楚。另一支麦克风收到了渔船归港的声音。下周将根据潮汐调整采样时间，补录清晨的海岸。',
  ],
  [
    '潮汐与石滩的节拍',
    '清晨六点半，风从海岸另一边吹来。潮汐改变了水线，也改变了碎石相互碰撞的节奏。把三天的声音排在一起，可以听到它们有时成串，有时沉默。',
  ],
  [
    '凌晨的海岸电台',
    '值班人把今晚的潮汐表读了两遍。旧收音机播出平静的声音，窗外正有两艘小船靠岸。节目最后是一段海岸的录音。',
  ],
  [
    '把潮汐画进日历',
    '一组学生做了本潮汐日历。每一页有两条曲线，分别描绘港池与外湾。记录同一天的潮汐，能帮助他们选择下一次出发的时间。',
  ],
  [
    '灯塔夜航日志',
    '夜航开始前，灯塔管理员检查了镜片上的雾气。甲板上的人核对潮汐表，看到第一束光时手表刚过九点。起雾后，灯塔只留下一个模糊的光点。',
  ],
  [
    '夜航的声音',
    '码头的夜航班次结束后，木栈桥还在轻轻摆动。我们收集缆绳摩擦的声音和灯塔下石阶积水滴落的声音，留作声音地图的开场。',
  ],
  [
    '一张会唱歌的地图',
    '孩子们沿海岸散步，把听到的声音写在纸上。芦苇的声音像翻书，雨棚的声音像一面小鼓。他们给每个声音画了不同形状的标记。',
  ],
  [
    '多雾天气的灯塔值守',
    '从高处向下看，海岸像一条若隐若现的弧线。灯塔外墙刚刷过白漆，楼梯间还有一点松节油的味道。',
  ],
  [
    '潮汐站的四只钟',
    '壁钟显示当地时间，电子钟记录仪器时钟。潮汐站还有一只停摆的旧钟，和一条刻在木板上的潮位刻度。',
  ],
  [
    '修复老码头的木凳',
    '志愿者从旧货市场找到了同样厚度的木板。长凳重新固定好后，等待渡船的乘客终于有地方休息。',
  ],
  [
    '夏季鸟类观察笔记',
    '盐沼里留下一串很深的脚印。我们按潮汐日历安排观察时间。小组沿海岸向北，来到背风的芦苇荡。刚举起望远镜，一只戴灰帽子的鸟飞向了远处的屋顶。',
  ],
  [
    '港池里的水下录音',
    '潜水麦克风放入水下三米，传回细小的敲击声。我们分不清声音来自码头支架，还是来自船底。春季潮汐变化大，第二次录音改在防波堤内侧。',
  ],
  [
    'Field Notes · 雾夜航标',
    'A night walk to the lighthouse. The field recorder picked up a ferry bell, two voices and a short burst of wind. 次日核对时间，录音与夜航日志的记录一致。',
  ],
  [
    'Harbor at night',
    'At night the ferry terminal is almost silent. A field recorder captures the rustle of paper tickets and a dock gate rolling shut. Each night leaves a different trace.',
  ],
  [
    'Coastal field kit',
    'Keep the field cards dry. Write the tide, the time and the location on each card. Every field recorder has its own label and a small waterproof pouch.',
  ],
  [
    'The last ferry',
    'We stayed on deck for the night crossing. A lighthouse flashed behind the ferry, briefly revealing the birds circling above it.',
  ],
  [
    '录音手册 · Field recording',
    '录制海岸环境时，先记录日期、潮汐和天气。每次更换麦克风，重新校对设备编号。Field recording checklist: windscreen, spare cells, headphones and a pencil.',
  ],
  [
    '海边的纸张工作坊',
    '我们用捡来的落叶压制封面，把旅途中收集的票根编成一本手册。蓝色纸张来自一家不再营业的海报印刷厂。',
  ],
]
export const sample: Source[] = notes.map(([title, text]) => ({ title, text }))
export const examples = ['潮汐 海岸 声音', '夜航 灯塔', 'night field']
