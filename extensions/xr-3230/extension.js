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
        { id: "move", group: "motion", label: "转到", key: "btn.move" },
        { id: "torqueOff", group: "motion", label: "释放扭矩", key: "btn.torqueOff" },
        { id: "setCenter", group: "config", label: "设置中值", key: "btn.setCenter" },
        { id: "setId", group: "config", label: "修改 ID", input: "id", key: "btn.setId" },
        { id: "setBaud", group: "config", label: "修改波特率", input: "baud", key: "btn.setBaud" }
      ],
      resources: [
        { name: "使用说明", url: "https://xiaorgeek.yuque.com/mrht1w/kdgdu7/ldwku81mus7p6i2m", key: "res.userGuide" },
        { name: "Arduino示例", url: "https://xiaorgeek.yuque.com/mrht1w/kdgdu7/grrw8okgsfdqaaig", key: "res.arduinoExample" },
        { name: "STM32示例", url: "https://xiaorgeek.yuque.com/mrht1w/kdgdu7/ny9puz5gkp8uk199", key: "res.stm32Example" },
        { name: "树莓派示例", url: "https://xiaorgeek.yuque.com/mrht1w/kdgdu7/ypmognokf8qf9aot", key: "res.raspberryExample" },
        { name: "内存表解析", url: "https://xiaorgeek.yuque.com/mrht1w/kdgdu7/hrip6crz49t26kkq", key: "res.memoryTable" },
        { name: "通讯协议手册", url: "https://xiaorgeek.yuque.com/mrht1w/kdgdu7/tsspym6f3i0pn7wr", key: "res.protocolManual" },
        { name: "Arduino SDK", url: "https://ceoifung.github.io/servo_sdk/scservo/Servo_Arduino-main.zip", key: "res.arduinoSDK" },
        { name: "STM32 SDK", url: "https://ceoifung.github.io/servo_sdk/scservo/Servo_stm32HAL-main.zip", key: "res.sTM32SDK" },
        { name: "Linux SDK", url: "https://ceoifung.github.io/servo_sdk/scservo/Servo_Linux-main.zip", key: "res.linuxSDK" },
        { name: "Python SDK", url: "https://ceoifung.github.io/servo_sdk/scservo/Servo_Python-main.zip", key: "res.pythonSDK" }
      ],
      registers: [
        reg(0, "firmwareMajor", "固件主版本号", "EPROM", "r", 1),
        reg(1, "firmwareMinor", "固件次版本号", "EPROM", "r", 2),
        reg(3, "modelMajor", "舵机主版本号", "EPROM", "r", 1),
        reg(4, "modelMinor", "舵机次版本号", "EPROM", "r", 1),
        reg(5, "id", "ID", "EPROM", "rw", 1, { role: "id" }),
        reg(6, "baud", "波特率", "EPROM", "rw", 1, { role: "baud" }),
        reg(7, "reserved", "预留地址", "EPROM", "rw", 1),
        reg(8, "replyLevel", "应答状态级别", "EPROM", "rw", 1),
        reg(9, "minAngleLimit", "最小角度限制", "EPROM", "rw", 2),
        reg(11, "maxAngleLimit", "最大角度限制", "EPROM", "rw", 2),
        reg(13, "maxTemperature", "最高温度上限", "EPROM", "rw", 1),
        reg(14, "maxVoltage", "最高输入电压", "EPROM", "rw", 1),
        reg(15, "minVoltage", "最低输入电压", "EPROM", "rw", 1),
        reg(16, "maxTorque", "最大扭矩", "EPROM", "rw", 1),
        reg(18, "phase", "相位", "EPROM", "rw", 1),
        reg(19, "unloadCondition", "卸载条件", "EPROM", "rw", 1),
        reg(20, "ledAlarmCondition", "LED报警条件", "EPROM", "rw", 1),
        reg(21, "pGain", "P比例系数", "EPROM", "rw", 1),
        reg(22, "dGain", "D微分系数", "EPROM", "rw", 1),
        reg(23, "iGain", "I积分系数", "EPROM", "rw", 1),
        reg(24, "minStartForce", "最小启动力", "EPROM", "rw", 1),
        reg(25, "integralLimit", "积分限制", "EPROM", "rw", 1),
        reg(26, "deadbandCW", "顺时针不灵敏区", "EPROM", "rw", 1),
        reg(27, "deadbandCCW", "逆时针不灵敏区", "EPROM", "rw", 1),
        reg(28, "protectionCurrent", "保护电流", "EPROM", "rw", 2),
        reg(30, "angleResolution", "角度分辨率", "EPROM", "rw", 1),
        reg(31, "positionOffset", "位置偏移", "EPROM", "rw", 2),
        reg(33, "runMode", "运行模式", "EPROM", "rw", 1),
        reg(34, "protectionTorque", "保护扭矩", "EPROM", "rw", 1),
        reg(35, "protectionTime", "保护时间", "EPROM", "rw", 1),
        reg(36, "overloadTorque", "过载扭矩", "EPROM", "rw", 1),
        reg(37, "speedLoopPGain", "速度闭环P比例系数", "EPROM", "rw", 1),
        reg(38, "overcurrentProtectionTime", "过流保护时间", "EPROM", "rw", 1),
        reg(39, "speedLoopIGain", "速度闭环I积分系数", "EPROM", "rw", 1),
        reg(40, "torqueEnable", "扭矩开关", "SRAM", "rw", 1),
        reg(41, "accel", "加速度", "SRAM", "rw", 1),
        reg(42, "targetPosition", "目标位置", "SRAM", "rw", 2),
        reg(44, "pwmOpenLoopSpeed", "PWM开环速度", "SRAM", "rw", 2),
        reg(46, "runSpeed", "运行速度", "SRAM", "rw", 2),
        reg(48, "torqueLimit", "转矩限制", "SRAM", "rw", 2),
        reg(55, "lock", "锁标志", "SRAM", "rw", 1),
        reg(56, "position", "当前位置", "SRAM", "r", 2, { role: "position", chart: true }),
        reg(58, "speed", "当前速度", "SRAM", "r", 2, { role: "speed", chart: true, signBit: 15 }),
        reg(60, "load", "当前负载", "SRAM", "r", 2, { role: "torque", chart: true }),
        reg(62, "voltage", "当前电压", "SRAM", "r", 1, { role: "voltage", scale: 0.1, unit: "V", chart: true, chartDefault: false, gauge: { min: 0, max: 12 } }),
        reg(63, "temperature", "当前温度", "SRAM", "r", 1, { role: "temperature", unit: "℃", chart: true, chartDefault: false, gauge: { min: 0, max: 100 } }),
        reg(64, "asyncWriteFlag", "异步写标志", "SRAM", "r", 1),
        reg(65, "servoStatus", "舵机状态", "SRAM", "r", 1),
        reg(66, "moveFlag", "移动标志", "SRAM", "r", 1),
        reg(69, "current", "当前电流", "SRAM", "r", 1, { role: "current", unit: "mA", chart: true, chartDefault: false, gauge: { min: 0, max: 20 } }),
        reg(80, "moveSpeedThreshold", "移动速度阀值", "DEFAULT", "r", 1),
        reg(81, "sampleTime", "DTs(ms)", "DEFAULT", "r", 1),
        reg(82, "speedUnitFactor", "速度单位系数", "DEFAULT", "r", 1),
        reg(83, "minSpeedLimit", "最小速度限制", "DEFAULT", "r", 1),
        reg(84, "maxSpeedLimit", "最大速度限制", "DEFAULT", "r", 1),
        reg(85, "accelLimit", "加速度度限制", "DEFAULT", "r", 1),
        reg(86, "accelMultiplier", "加速度倍数", "DEFAULT", "r", 1)
      ]
    };
  }
};

function reg(address, id, name, area, access, size, extra) {
  return Object.assign({ address, id, name, area, access, size, signed: false, scale: 1 }, extra || {});
}
