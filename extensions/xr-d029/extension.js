globalThis.Extension = class Extension {
  getInfo() {
    return {
      id: "xr-d029",
      name: "XR-D029",
      description: "飞特总线舵机。参数可读写，监控有位置、速度、负载、电压和温度。",
      version: "1.0.2",
      cover: "cover.png",
      baudrates: [500000, 250000, 128000, 115200, 76800, 57600, 38400],
      defaultBaud: 500000,
      scan: { from: 0, to: 253 },
      broadcastId: 254,
      protocol: { family: "v1", txHeader: [255, 255], rxHeader: [255, 255], endian: "big" },
      motion: { min: 0, max: 1023, center: 511, speed: 1000, accel: 1000 },
      operations: {
        move: {
          address: 42,
          fields: [
            { field: "position", size: 2 },
            { field: "time", size: 2 },
            { field: "speed", size: 2 }
          ]
        },
        torqueOff: { address: 40, data: [0] },
        setCenter: { address: 40, data: [128] },
        unlockEprom: { address: 48, data: [0] },
        lockEprom: { address: 48, data: [1] },
        setId: { address: 5, size: 1, unlock: true, relock: "new" },
        setBaud: { address: 6, size: 1, encode: "index", indexBase: 1, unlock: true, apply: "switch" }
      },
      buttons: [
        { id: "move", group: "motion", label: "转到" },
        { id: "torqueOff", group: "motion", label: "释放扭矩" },
        { id: "setCenter", group: "config", label: "设置中值" },
        { id: "setId", group: "config", label: "修改 ID", input: "id" },
        { id: "setBaud", group: "config", label: "修改波特率", input: "baud" }
      ],
      resources: [
        { name: "使用说明", url: "https://xiaorgeek.yuque.com/mrht1w/nzrivm/fc1mdisogqae7rq2" },
        { name: "Arduino示例", url: "https://xiaorgeek.yuque.com/mrht1w/nzrivm/ex9oe8lcgnfz8bl4" },
        { name: "STM32示例", url: "https://xiaorgeek.yuque.com/mrht1w/nzrivm/kgdsxx5rufadgi8s" },
        { name: "树莓派示例", url: "https://xiaorgeek.yuque.com/mrht1w/nzrivm/ba0ysdlo5lvl6xfk" },
        { name: "通讯协议手册", url: "https://xiaorgeek.yuque.com/mrht1w/nzrivm/amkcgrdaxs2gn298" },
        { name: "内存表解析", url: "https://xiaorgeek.yuque.com/mrht1w/nzrivm/osma4xd5gaaoac9p" },
        { name: "Arduino SDK", url: "https://ceoifung.github.io/servo_sdk/scservo/Servo_Arduino-main.zip" },
        { name: "Python SDK", url: "https://ceoifung.github.io/servo_sdk/scservo/Servo_Python-main.zip" }
      ],
      registers: [
        reg(0, "固件主版本号", "EPROM", "r", 1),
        reg(1, "固件次版本号", "EPROM", "r", 1),
        reg(3, "舵机主版本号", "EPROM", "r", 1),
        reg(4, "舵机次版本号", "EPROM", "r", 1),
        reg(5, "ID", "EPROM", "rw", 1, { role: "id" }),
        reg(6, "波特率", "EPROM", "rw", 1, { role: "baud" }),
        reg(7, "预留地址", "EPROM", "rw", 1),
        reg(8, "应答状态级别", "EPROM", "rw", 1),
        reg(9, "最小角度限制", "EPROM", "rw", 2),
        reg(11, "最大角度限制", "EPROM", "rw", 2),
        reg(13, "最高温度上限", "EPROM", "rw", 1),
        reg(14, "最高输入电压", "EPROM", "rw", 1),
        reg(15, "最低输入电压", "EPROM", "rw", 1),
        reg(16, "最大扭矩", "EPROM", "rw", 1),
        reg(18, "相位", "EPROM", "rw", 1),
        reg(19, "卸载条件", "EPROM", "rw", 1),
        reg(20, "LED报警条件", "EPROM", "rw", 1),
        reg(21, "P比例系数", "EPROM", "rw", 1),
        reg(22, "D微分系数", "EPROM", "rw", 1),
        reg(24, "最小启动力", "EPROM", "rw", 1),
        reg(26, "顺时针不灵敏区", "EPROM", "rw", 1),
        reg(27, "逆时针不灵敏区", "EPROM", "rw", 1),
        reg(37, "保护扭矩", "EPROM", "rw", 1),
        reg(38, "保护时间", "EPROM", "rw", 1),
        reg(39, "过载扭矩", "EPROM", "rw", 1),
        reg(40, "扭矩开关", "SRAM", "rw", 1),
        reg(42, "目标位置", "SRAM", "rw", 2),
        reg(44, "运行时间", "SRAM", "rw", 2),
        reg(46, "运行速度", "SRAM", "rw", 2),
        reg(48, "锁标志", "SRAM", "rw", 1),
        reg(56, "当前位置", "SRAM", "r", 2, { role: "position", chart: true }),
        reg(58, "当前速度", "SRAM", "r", 2, { role: "speed", chart: true, signBit: 15 }),
        reg(60, "当前负载", "SRAM", "r", 2, { role: "torque", chart: true }),
        reg(62, "当前电压", "SRAM", "r", 1, { role: "voltage", unit: "V", chart: true, chartDefault: false, gauge: { min: 0, max: 150 } }),
        reg(63, "当前温度", "SRAM", "r", 1, { role: "temperature", unit: "℃", chart: true, chartDefault: false, gauge: { min: 0, max: 100 } }),
        reg(64, "异步写标志", "SRAM", "r", 1),
        reg(65, "舵机状态", "SRAM", "r", 1),
        reg(66, "移动标志", "SRAM", "r", 1),
        reg(78, "PWM模式最大步进", "DEFAULT", "r", 1),
        reg(80, "DTs(ms)", "DEFAULT", "r", 1),
        reg(81, "最小速度限制*50", "DEFAULT", "r", 1),
        reg(82, "最大速度限制*50", "DEFAULT", "r", 1),
        reg(83, "加速度", "DEFAULT", "r", 1)
      ]
    };
  }
};

function reg(address, name, area, access, size, extra) {
  return Object.assign({ address, name, area, access, size, signed: false, scale: 1 }, extra || {});
}
