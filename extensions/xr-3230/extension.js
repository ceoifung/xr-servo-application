// 舵机扩展模板。复制本文件，改 getInfo() 里的型号、寄存器和 operations。
// 软件只开发一次：把这个文件和 cover.png 放到 https 目录，用户从云端目录或网址加载。
// command 类能力写在 operations 里。buttons 决定控制页按钮：group 用 motion 或 config，没有 setCenter 就不会出现设置中值。
// chart: true 的寄存器进入曲线；gauge 进入仪表。没有电流寄存器，界面就不会画电流。
globalThis.Extension = class Extension {
  getInfo() {
    return {
      id: "xr-3230",
      name: "XR-3230",
      description: "飞特总线舵机。参数表可读写，监控包含位置、速度、负载、电压、温度和电流。",
      version: "1.0.2",
      cover: "cover.png",
      baudrates: [1000000, 500000, 250000, 128000, 115200, 76800, 57600, 38400],
      defaultBaud: 1000000,
      scan: { from: 0, to: 253 },
      broadcastId: 254,
      protocol: { family: "v1", txHeader: [255, 255], rxHeader: [255, 255], endian: "little" },
      motion: { min: 0, max: 4095, center: 2048, speed: 1000, accel: 50 },
      operations: {
        move: {
          address: 41,
          fields: [
            { field: "accel", size: 1 },
            { field: "position", size: 2 },
            { const: [0, 0] },
            { field: "speed", size: 2 }
          ]
        },
        torqueOff: { address: 40, data: [0] },
        setCenter: { address: 40, data: [128] },
        unlockEprom: { address: 55, data: [0] },
        lockEprom: { address: 55, data: [1] },
        setId: { address: 5, size: 1, unlock: true, relock: "new" },
        setBaud: { address: 6, size: 1, encode: "index", indexBase: 0, unlock: true, apply: "switch" }
      },
      buttons: [
        { id: "move", group: "motion", label: "转到" },
        { id: "torqueOff", group: "motion", label: "释放扭矩" },
        { id: "setCenter", group: "config", label: "设置中值" },
        { id: "setId", group: "config", label: "修改 ID", input: "id" },
        { id: "setBaud", group: "config", label: "修改波特率", input: "baud" }
      ],
      resources: [
        { name: "使用说明", url: "https://xiaorgeek.yuque.com/mrht1w/kdgdu7/ldwku81mus7p6i2m" },
        { name: "Arduino示例", url: "https://xiaorgeek.yuque.com/mrht1w/kdgdu7/grrw8okgsfdqaaig" },
        { name: "STM32示例", url: "https://xiaorgeek.yuque.com/mrht1w/kdgdu7/ny9puz5gkp8uk199" },
        { name: "树莓派示例", url: "https://xiaorgeek.yuque.com/mrht1w/kdgdu7/ypmognokf8qf9aot" },
        { name: "内存表解析", url: "https://xiaorgeek.yuque.com/mrht1w/kdgdu7/hrip6crz49t26kkq" },
        { name: "通讯协议手册", url: "https://xiaorgeek.yuque.com/mrht1w/kdgdu7/tsspym6f3i0pn7wr" },
        { name: "Arduino SDK", url: "https://ceoifung.github.io/servo_sdk/scservo/Servo_Arduino-main.zip" },
        { name: "STM32 SDK", url: "https://ceoifung.github.io/servo_sdk/scservo/Servo_stm32HAL-main.zip" },
        { name: "Linux SDK", url: "https://ceoifung.github.io/servo_sdk/scservo/Servo_Linux-main.zip" },
        { name: "Python SDK", url: "https://ceoifung.github.io/servo_sdk/scservo/Servo_Python-main.zip" }
      ],
      registers: [
        reg(0, "固件主版本号", "EPROM", "r", 1),
        reg(1, "固件次版本号", "EPROM", "r", 2),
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
        reg(23, "I积分系数", "EPROM", "rw", 1),
        reg(24, "最小启动力", "EPROM", "rw", 1),
        reg(25, "积分限制", "EPROM", "rw", 1),
        reg(26, "顺时针不灵敏区", "EPROM", "rw", 1),
        reg(27, "逆时针不灵敏区", "EPROM", "rw", 1),
        reg(28, "保护电流", "EPROM", "rw", 2),
        reg(30, "角度分辨率", "EPROM", "rw", 1),
        reg(31, "位置偏移", "EPROM", "rw", 2),
        reg(33, "运行模式", "EPROM", "rw", 1),
        reg(34, "保护扭矩", "EPROM", "rw", 1),
        reg(35, "保护时间", "EPROM", "rw", 1),
        reg(36, "过载扭矩", "EPROM", "rw", 1),
        reg(37, "速度闭环P比例系数", "EPROM", "rw", 1),
        reg(38, "过流保护时间", "EPROM", "rw", 1),
        reg(39, "速度闭环I积分系数", "EPROM", "rw", 1),
        reg(40, "扭矩开关", "SRAM", "rw", 1),
        reg(41, "加速度", "SRAM", "rw", 1),
        reg(42, "目标位置", "SRAM", "rw", 2),
        reg(44, "PWM开环速度", "SRAM", "rw", 2),
        reg(46, "运行速度", "SRAM", "rw", 2),
        reg(48, "转矩限制", "SRAM", "rw", 2),
        reg(55, "锁标志", "SRAM", "rw", 1),
        reg(56, "当前位置", "SRAM", "r", 2, { role: "position", chart: true }),
        reg(58, "当前速度", "SRAM", "r", 2, { role: "speed", chart: true, signBit: 15 }),
        reg(60, "当前负载", "SRAM", "r", 2, { role: "torque", chart: true }),
        reg(62, "当前电压", "SRAM", "r", 1, { role: "voltage", scale: 0.1, unit: "V", chart: true, chartDefault: false, gauge: { min: 0, max: 12 } }),
        reg(63, "当前温度", "SRAM", "r", 1, { role: "temperature", unit: "℃", chart: true, chartDefault: false, gauge: { min: 0, max: 100 } }),
        reg(64, "异步写标志", "SRAM", "r", 1),
        reg(65, "舵机状态", "SRAM", "r", 1),
        reg(66, "移动标志", "SRAM", "r", 1),
        reg(69, "当前电流", "SRAM", "r", 1, { role: "current", unit: "mA", chart: true, chartDefault: false, gauge: { min: 0, max: 20 } }),
        reg(80, "移动速度阀值", "DEFAULT", "r", 1),
        reg(81, "DTs(ms)", "DEFAULT", "r", 1),
        reg(82, "速度单位系数", "DEFAULT", "r", 1),
        reg(83, "最小速度限制", "DEFAULT", "r", 1),
        reg(84, "最大速度限制", "DEFAULT", "r", 1),
        reg(85, "加速度度限制", "DEFAULT", "r", 1),
        reg(86, "加速度倍数", "DEFAULT", "r", 1)
      ]
    };
  }
};

function reg(address, name, area, access, size, extra) {
  return Object.assign({ address, name, area, access, size, signed: false, scale: 1 }, extra || {});
}
