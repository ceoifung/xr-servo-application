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
        { id: "move", group: "motion", label: "转到", key: "btn.move" },
        { id: "torqueOff", group: "motion", label: "释放扭矩", key: "btn.torqueOff" },
        { id: "setCenter", group: "config", label: "设置中值", key: "btn.setCenter" },
        { id: "setId", group: "config", label: "修改 ID", input: "id", key: "btn.setId" },
        { id: "setBaud", group: "config", label: "修改波特率", input: "baud", key: "btn.setBaud" }
      ],
      resources: [
        { name: "使用说明", url: "https://xiaorgeek.yuque.com/mrht1w/nzrivm/fc1mdisogqae7rq2", key: "res.userGuide" },
        { name: "Arduino示例", url: "https://xiaorgeek.yuque.com/mrht1w/nzrivm/ex9oe8lcgnfz8bl4", key: "res.arduinoExample" },
        { name: "STM32示例", url: "https://xiaorgeek.yuque.com/mrht1w/nzrivm/kgdsxx5rufadgi8s", key: "res.stm32Example" },
        { name: "树莓派示例", url: "https://xiaorgeek.yuque.com/mrht1w/nzrivm/ba0ysdlo5lvl6xfk", key: "res.raspberryExample" },
        { name: "通讯协议手册", url: "https://xiaorgeek.yuque.com/mrht1w/nzrivm/amkcgrdaxs2gn298", key: "res.protocolManual" },
        { name: "内存表解析", url: "https://xiaorgeek.yuque.com/mrht1w/nzrivm/osma4xd5gaaoac9p", key: "res.memoryTable" },
        { name: "Arduino SDK", url: "https://ceoifung.github.io/servo_sdk/scservo/Servo_Arduino-main.zip", key: "res.arduinoSDK" },
        { name: "Python SDK", url: "https://ceoifung.github.io/servo_sdk/scservo/Servo_Python-main.zip", key: "res.pythonSDK" }
      ],
      registers: [
        reg(0, "firmwareMajor", "固件主版本号", "EPROM", "r", 1),
        reg(1, "firmwareMinor", "固件次版本号", "EPROM", "r", 1),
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
        reg(24, "minStartForce", "最小启动力", "EPROM", "rw", 1),
        reg(26, "deadbandCW", "顺时针不灵敏区", "EPROM", "rw", 1),
        reg(27, "deadbandCCW", "逆时针不灵敏区", "EPROM", "rw", 1),
        reg(37, "protectionTorque", "保护扭矩", "EPROM", "rw", 1),
        reg(38, "protectionTime", "保护时间", "EPROM", "rw", 1),
        reg(39, "overloadTorque", "过载扭矩", "EPROM", "rw", 1),
        reg(40, "torqueEnable", "扭矩开关", "SRAM", "rw", 1),
        reg(42, "targetPosition", "目标位置", "SRAM", "rw", 2),
        reg(44, "runTime", "运行时间", "SRAM", "rw", 2),
        reg(46, "runSpeed", "运行速度", "SRAM", "rw", 2),
        reg(48, "lock", "锁标志", "SRAM", "rw", 1),
        reg(56, "position", "当前位置", "SRAM", "r", 2, { role: "position", chart: true }),
        reg(58, "speed", "当前速度", "SRAM", "r", 2, { role: "speed", chart: true, signBit: 15 }),
        reg(60, "load", "当前负载", "SRAM", "r", 2, { role: "torque", chart: true }),
        reg(62, "voltage", "当前电压", "SRAM", "r", 1, { role: "voltage", unit: "V", chart: true, chartDefault: false, gauge: { min: 0, max: 150 } }),
        reg(63, "temperature", "当前温度", "SRAM", "r", 1, { role: "temperature", unit: "℃", chart: true, chartDefault: false, gauge: { min: 0, max: 100 } }),
        reg(64, "asyncWriteFlag", "异步写标志", "SRAM", "r", 1),
        reg(65, "servoStatus", "舵机状态", "SRAM", "r", 1),
        reg(66, "moveFlag", "移动标志", "SRAM", "r", 1),
        reg(78, "pwmMaxStep", "PWM模式最大步进", "DEFAULT", "r", 1),
        reg(80, "sampleTime", "DTs(ms)", "DEFAULT", "r", 1),
        reg(81, "minSpeedLimit", "最小速度限制*50", "DEFAULT", "r", 1),
        reg(82, "maxSpeedLimit", "最大速度限制*50", "DEFAULT", "r", 1),
        reg(83, "accel", "加速度", "DEFAULT", "r", 1)
      ]
    };
  }
};

function reg(address, id, name, area, access, size, extra) {
  return Object.assign({ address, id, name, area, access, size, signed: false, scale: 1 }, extra || {});
}
