/**
 * What a part is by the words of its name or description, in Turkish and English ("10K 1/4W Direnç",
 * "Tactile Switch 6x6"). The thing itself is asked for before what it is made of or used for: a motor
 * driver board is a module, a DIP socket a connector, an LED driver no LED.
 */
import type { CategoryHit } from './types';

/** Lower case without accents, for every Turkish spelling: "DİRENÇ", "Direnç" and "direnc" are one word. */
export function foldWords(text: string): string {
  return text.replace(/[İIı]/g, 'i').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[µμ]/g, 'u').replace(/[ωΩ]/g, 'ohm').replace(/(\d),(?=\d)/g, '$1.');
}

type Sub = string | Array<[RegExp, string]>;
interface WordRule { is: RegExp; not?: RegExp; category: string; sub: Sub }

const SMD = /\b(smd|smt|chip|0?201|0?402|0?603|0?805|1206|1210|1812|2010|2512)\b/;
const MODULE = [
  [/\b(lcd|oled|tft|ekran\w*|display)\b/, 'Display'],
  [/\b(motor|stepper|step motor|h.?bridge|mosfet)\b/, 'Motor Driver'],
  [/\b(bluetooth|wi-?fi|kablosuz|wireless|lora|gsm|gprs|rfid|nfc|rf|nrf24\w*|xbee|zigbee)\b/, 'RF / Wireless'],
  [/\b(regulator\w*|dc.?dc|voltaj|sarj|guc|power supply|buck|boost|step.?(up|down)|charger)\b/, 'Power Supply'],
  [/\b(sensor\w*|algilayici)\b/, 'Sensor Board'],
  [/\b(programlayici|programmer|debugger|st-?link|usbasp)\b/, 'Programmer / Debugger'],
  [/\b(voltmetre|ampermetre|wattmetre|voltmeter|ammeter|panel ?met(re|er))\b/, 'Panel Meter'],
] as Array<[RegExp, string]>;

/** In this order; the first rule that fits decides. An empty category means "known to be none of ours". */
const RULES: WordRule[] = [
  // Goods and hardware, before the parts whose name they carry.
  { is: /\blehim (teli|pastasi)|^lehim\b|\bsolder (wire|paste)\b/, category: 'Consumables', sub: 'Solder' },
  { is: /\bflux\b|\bdekapan\b/, category: 'Consumables', sub: 'Flux' },
  { is: /\bmakaron\w*|\bheat.?shrink/, category: 'Consumables', sub: 'Heat Shrink' },
  { is: /\bizole bant|\binsulating tape|\belektrik bandi/, category: 'Consumables', sub: 'Insulating Tape' },
  { is: /\b(havya\w*|yan keski|cimbiz|tornavida\w*|pense)\b/, category: 'Consumables', sub: 'Hand Tools' },
  { is: /\bsogutucu|\bheat ?sink/, category: 'Mechanical', sub: 'Heat Sink' },
  { is: /\bdistans\w*|\bstandoffs?\b|\baralayici/, category: 'Mechanical', sub: 'Standoff' },
  { is: /\bpil (yuva|yatag)\w*|\bbattery holder/, category: 'Mechanical', sub: 'Battery Holder' },
  { is: /\b(vida|somun)(si|su|lar|lari)?\b|\b(screws?|hex nuts?)\b(?! term)/, category: 'Mechanical', sub: 'Screw / Nut' },
  { is: /\bproje kutu\w*|\bplastik kutu\w*|\benclosure/, category: 'Mechanical', sub: 'Enclosure' },
  { is: /\bbreadboard|\bperfboard|\bpertina(ks|x|k)\b|\bbakir (plaket|kaplama)|\bdelikli plaket|\bcopper clad/, category: 'Mechanical', sub: 'PCB / Board' },
  { is: /\bfan\b/, category: 'Mechanical', sub: 'Fan' },
  { is: /\bsigorta\w*|\b(fuses?|polyfuse|pptc)\b/, category: '', sub: '' },

  // Boards and modules, before the chip that is on them.
  { is: /\b(nodemcu|devkit\w*|wemos|raspberry|arduino)\b|\bgelistirme kart|\b(development|evaluation) board/, not: /\barduino (icin|uyumlu)|\bfor arduino|\buyumlu\b/, category: 'Modules', sub: 'Development Board' },
  { is: /\bmodul\w*|\bmodules?\b|\bshield\b|\bkarti\b|\b(driver|breakout|relay|sensor|expansion) board/, not: /\/ ?modul|\bigbt mod|\bpower modules?\b.*\bipm|\bmodul(at|e?r)/, category: 'Modules', sub: MODULE },
  { is: /\b7.?seg\w*|\bseven.?segment/, not: /\b(driver|decoder|surucu|latch)\w*/, category: 'LEDs', sub: '7-Segment' },
  { is: /\b(lcd|oled|tft)\b|\bekran\b/, not: /\b(driver|surucu|controller)\w*/, category: 'Modules', sub: 'Display' },

  // Connectors. "Soket" and "header" come with the name of what they hold.
  { is: /\b(dip|ic|entegre) ?so(?:ck|k)et/, category: 'Connectors', sub: 'IC Socket' },
  { is: /\bklemens\w*|\bterminal blo[ck]|\bscrew terminal/, category: 'Connectors', sub: 'Terminal Block' },
  { is: /\bdc (barrel )?(jack|soket|guc soketi)|\b(power|barrel) jack/, category: 'Connectors', sub: 'DC Jack' },
  { is: /\bheaders?\b|\bpin ?baslik/, category: 'Connectors', sub: [[/\b(disi|female)\b/, 'Socket'], [/./, 'Pin Header']] },
  {
    is: /\bkon+ektor\w*|\bconnectors?\b|\breceptacle|\bso(?:ck|k)et(i|ler|leri|s)?\b|\bjst\b|\bmolex\b|\brj45\b|\bxt[369]0\b/,
    not: /\btransformer/,
    category: 'Connectors',
    sub: [[/\busb\b/, 'USB'], [/\bjst\b/, 'JST'], [/\bmolex\b/, 'Molex'], [/\brj-?45\b/, 'RJ45'], [/\bd-?sub\b|\bdb-?(9|15|25|37)\b/, 'D-Sub'], [/\bxt[36]0\b/, 'XT60 / XT30'],
      [/\b(sma|bnc|ipex|u\.?fl|rf|koaksiyel|coax\w*)\b/, 'RF / Coaxial'], [/\bidc\b|\bribbon/, 'IDC / Ribbon']],
  },
  { is: /\b(jumper )?kablo(su|lar|lari)?\b|\bcables?\b|\bjumper wires?\b|\bhook.?up wire/, category: 'Mechanical', sub: 'Cable / Wire' },

  // Potentiometers and switches ("sürgülü" and "slide" are both).
  { is: /\bdigital pot/, category: 'ICs', sub: '' },
  {
    is: /\bpotansiyometre\w*|\bpotentiometers?\b|\btrim ?pots?\b|\btrimmer (res|pot)/,
    category: 'Potentiometers',
    sub: [[/\bcok tur\w*|\bmulti.?turn|\b3296\w?\b/, 'Multi-turn'], [/\btrim/, 'Trimpot'], [/\bsurgulu|\bslide/, 'Slide'], [/\blog/, 'Logarithmic'], [/\blin(eer|ear)/, 'Linear'], [/\brotary/, 'Rotary']],
  },
  { is: /\b(analog|bilateral|load|power) (switch|anahtar)/, category: 'ICs', sub: '' },
  {
    is: /\bbuton\w*|\b(push ?button|tact|tactile|toggle|rocker)\b|\banahtar\w*|\bswitch(es)?\b|\b(rotary|doner) encoder|\benkoder/,
    not: /\b(mosfet|transistor|diode|diyot|hall|reed|driver|regulator|converter|controller|built|internal|integrated)\w*/,
    category: 'Switches',
    sub: [[/\benco|\benko/, 'Encoder'], [/\btoggle|\bmts/, 'Toggle'], [/\bsurgulu|\bkaydirmali|\bslide/, 'Slide'], [/\bdip\b/, 'DIP'], [/\brocker|\bkcd/, 'Rocker'], [/\blimit|\bmi[ck]ro ?(switch|anahtar)|\bsinir/, 'Limit'],
      [/\brotary|\bkomutator/, 'Rotary'], [/\bbuton|\bbutton|\btact/, 'Tactile']],
  },

  // What stands between light and electronics.
  { is: /\bopto-?(ku?p\w*|coupler|isolator|tri[ay]\w*)|\bphoto-?coupler|\bphoto-?transistor output/, category: 'ICs', sub: 'Optocoupler' },
  { is: /\bled\w{0,3} (driver|surucu)|\bbacklight driver|\bconstant current.{0,12}led/, category: 'ICs', sub: 'LED Driver' },
  { is: /\b(photo-?diodes?|foto-?diyot\w*|photo-?transistors?|foto-?transistor\w*)\b/, category: 'LEDs', sub: 'Photodiode / Phototransistor' },
  {
    is: /\bsensor\w*|\balgilayici|\bldr\b|\bload cell|\byuk hucresi|\bphoto-?interrupter/,
    category: 'Sensors',
    sub: [[/\bnem\b|\bhumid/, 'Humidity'], [/\bsicaklik|\btemp|\bthermo/, 'Temperature'], [/\bbasinc|\bpressure|\bbarom/, 'Pressure'], [/\bhall\b/, 'Hall Effect'], [/\bakim|\bcurrent/, 'Current'],
      [/\bimu\b|\bgyro.*\bacc|\bacc.*\bgyro|\bivme.*\b(gyro|jiro)/, 'IMU'], [/\bivme|\baccel/, 'Accelerometer'], [/\bgyro|\bjiro/, 'Gyroscope'], [/\bpir\b|\bhareket|\bmotion/, 'PIR (Motion)'],
      [/\bultras/, 'Ultrasonic'], [/\bmesafe|\bdistance|\btof\b|\blidar/, 'Distance / ToF'], [/\bldr\b|\bisik|\blight|\brenk|\bcolou?r/, 'Light / Color'], [/\bgas\b|\bgaz\b/, 'Gas'],
      [/\bload cell|\byuk huc|\bagirlik|\bstrain|\bforce/, 'Force / Strain'], [/\bprox|\byaklas|\bkizilotesi|\breflective|\binterrupter/, 'Proximity']],
  },
  { is: /\blazer\b|\blaser\b/, category: 'LEDs', sub: 'Laser' },
  {
    is: /\bled(s|ler|i)?\b/,
    category: 'LEDs',
    sub: [[/\bws28\w+|\bsk68\w+|\badres\w*|\baddressable/, 'Addressable'], [/\brgb\b/, 'RGB'], [/\bir\b|\bkizilotesi|\binfrared/, 'IR'], [/\buv\b/, 'UV'], [/\bpower\b|\b\d+w\b/, 'High-Power'], [/./, 'Indicator']],
  },

  // Wound and moving parts.
  { is: /\b(relay|role) (driver|surucu)/, category: 'ICs', sub: 'Darlington Array' },
  {
    is: /\btrafo\w*|\btransformator\w*|\btransformers?\b/,
    category: 'Transformers',
    sub: [[/\bakim\b|\bcurrent\b|\bpulse/, 'Pulse / Current'], [/\bses\b|\baudio/, 'Audio'], [/\btoroid/, 'Toroidal'], [/\bizolasyon|\bisolation/, 'Isolation']],
  },
  { is: /\brole(si|ler|leri)?\b|\brelays?\b/, category: 'Relays', sub: [[/\bssr\b|\bsolid state|\bkati hal/, 'Solid State'], [/\breed/, 'Reed'], [/\bdpdt\b/, 'DPDT'], [/\bspdt\b/, 'SPDT'], [/\bspst\b/, 'SPST']] },

  // Diodes that regulate, before the regulators.
  { is: /\bzener/, category: 'Diodes', sub: 'Zener' },
  { is: /\btvs\b|\btransil|\btransient volt/, category: 'Diodes', sub: 'TVS' },
  { is: /\bkopru diyot|\bdiode bridge|\bbridge (rectifier|diode)|\bkopru dogrultucu/, category: 'Diodes', sub: 'Bridge Rectifier' },

  // Circuits by what they do.
  { is: /\bmikrodenetleyici|\bmikrokontrol\w*|\bmicrocontrollers?\b|\bmcu\b/, category: 'Microcontrollers', sub: [[/\bavr\b|\batmega|\battiny/, 'AVR (Atmel)'], [/\bstm32/, 'STM32 (ARM Cortex-M)'], [/\bpic\d*/, 'PIC'], [/\besp(32|8266)/, 'ESP32 / ESP8266']] },
  { is: /\bgate drive|\bmosfet (driver|surucu)|\bhigh.?low side driver|\bhalf.?bridge driver/, category: 'ICs', sub: 'Gate Driver' },
  { is: /\bstep(per)?( motor)? (driver|surucu|controller)/, category: 'ICs', sub: 'Stepper Driver' },
  { is: /\bmotor (driver|surucu)|\b(h|full).?bridge/, category: 'ICs', sub: 'Motor Driver' },
  { is: /\bpwm (control|kontrol)\w*|\bpwm entegre/, category: 'ICs', sub: 'PWM Controller' },
  { is: /\b(audio|ses|class.?d)\b.{0,20}\bamp\w*|\bses yukselt/, category: 'ICs', sub: 'Audio Amplifier' },
  { is: /\binstrumentation amp/, category: 'ICs', sub: 'Instrumentation Amplifier' },
  { is: /\bop[ -]?amp\w*|\boperational amp|\boperasyonel/, category: 'ICs', sub: 'Op-Amp' },
  { is: /\bcomparators?\b|\bkarsilastirici|\bkomparator/, category: 'ICs', sub: 'Comparator' },
  { is: /\b555\b|\btimer ic\b|\bzamanlayici/, category: 'ICs', sub: 'Timer' },
  { is: /\bldo\b|\blow.?drop/, category: 'ICs', sub: 'LDO Regulator' },
  { is: /\bbuck.?boost|\bdc.?dc\b|\bsepic\b|\bflyback\b/, category: 'ICs', sub: 'DC-DC Converter' },
  { is: /\bbuck\b|\bstep.?down (conv|reg|sw)/, category: 'ICs', sub: 'Buck Converter' },
  { is: /\bboost (conv|reg)|\bstep.?up (conv|reg|sw)/, category: 'ICs', sub: 'Boost Converter' },
  { is: /\bvoltage reference|\bgerilim referans/, category: 'ICs', sub: 'Voltage Reference' },
  { is: /\bregulator\w*/, category: 'ICs', sub: [[/\bswitching/, 'Switching Regulator'], [/\blinear|\blineer/, 'Linear Regulator'], [/./, 'Voltage Regulator']] },
  { is: /\bshift register/, category: 'ICs', sub: 'Shift Register' },
  { is: /\b(de)?multiplexers?\b|\b(de)?mux\b/, category: 'ICs', sub: 'Multiplexer' },
  { is: /\b(nand|nor|xor|xnor|and|or) gates?\b|\bhex inverter|\bschmitt.?trigger/, category: 'ICs', sub: 'Logic Gate' },
  { is: /\bflip.?flop|\b(d.?type|transparent) latch|\b(binary|decade|ripple.?carry) counter|\bbcd\b.*\bdecoder|\b(octal|bus) (buffer|transceiver)|\bline driver/, category: 'ICs', sub: 'Logic' },
  { is: /\brs-?232/, category: 'ICs', sub: 'RS-232 Driver' },
  { is: /\brs-?(485|422)/, category: 'ICs', sub: 'RS-485 Transceiver' },
  { is: /\bcan (bus )?(transceiver|controller)/, category: 'ICs', sub: 'CAN Transceiver' },
  { is: /\busb.{0,4}(uart|ttl|serial|seri)\b/, category: 'ICs', sub: 'USB-UART' },
  { is: /\beeprom/, category: 'ICs', sub: 'EEPROM' },
  { is: /\b(spi|nor|nand) flash|\bflash (memory|bellek)/, category: 'ICs', sub: 'Flash Memory' },
  { is: /\brtc\b|\breal.?time clock|\bgercek zaman/, category: 'ICs', sub: 'RTC' },
  { is: /\bi\/?o expander/, category: 'ICs', sub: 'I/O Expander' },
  { is: /\bbattery charger|\bsarj entegre/, category: 'ICs', sub: 'Battery Charger' },
  { is: /\banalog.to.digital|\badc\b/, category: 'ICs', sub: 'ADC' },
  { is: /\bdigital.to.analog|\bdac\b/, category: 'ICs', sub: 'DAC' },
  { is: /\brf transceiver|\bghz transceiver/, category: 'ICs', sub: 'RF Transceiver' },

  // Switching and rectifying parts.
  { is: /\btri[ay][ck]\b/, category: 'Thyristors', sub: 'TRIAC' },
  { is: /\bdi[ay][ck]\b/, category: 'Thyristors', sub: 'DIAC' },
  { is: /\btristor\w*|\bthyristors?\b|\bscr\b/, category: 'Thyristors', sub: 'SCR' },
  { is: /\bigbt/, category: 'Transistors', sub: 'IGBT' },
  { is: /\bjfet/, category: 'Transistors', sub: 'JFET' },
  {
    is: /\bmosfet\w*|\btrench.?(mos|fet)/,
    category: 'Transistors',
    sub: [[/\bn[ -]?(kanal|ch|channel)\b.*\bp[ -]?(kanal|ch|channel)\b|\bp[ -]?(kanal|ch|channel)\b.*\bn[ -]?(kanal|ch|channel)\b/, ''], [/\bn[ -]?(kanal|ch|channel|mos)\b|\bn mosfet/, 'MOSFET N-Channel'], [/\bp[ -]?(kanal|ch|channel|mos)\b|\bp mosfet/, 'MOSFET P-Channel'], [/./, 'Power MOSFET']],
  },
  { is: /\bdarlington/, category: 'Transistors', sub: [[/\barray|\bdizi/, 'Darlington Array'], [/\bnpn\b/, 'Darlington NPN'], [/\bpnp\b/, 'Darlington PNP']] },
  { is: /\btransistor\w*|\bnpn\b|\bpnp\b|\bbjt\b/, category: 'Transistors', sub: [[/\bnpn\b.*\bpnp\b|\bpnp\b.*\bnpn\b/, ''], [/\bnpn\b/, 'BJT NPN'], [/\bpnp\b/, 'BJT PNP']] },
  {
    is: /\bdiyot\w*|\bdiodes?\b|\bschottky|\brectifiers?\b|\bdogrultucu/,
    category: 'Diodes',
    sub: [[/\bschottky/, 'Schottky'], [/\b(fast|ultra.?fast) rec|\bultra.?fast|\bhizli/, 'Fast Recovery'], [/\bvaricap|\bvarikap|\bvaractor/, 'Varactor'], [/\bsinyal|\bsignal/, 'Signal'], [/\bswitching/, 'Switching'], [/\brectif|\bdogrult/, 'Rectifier']],
  },

  // Passives.
  { is: /\bvaristor\w*|\bmov\b|^\d{2}d\d{3}k\b/, category: 'Varistors', sub: 'MOV' },
  { is: /\btermistor\w*|\bthermistors?\b|\bntc\b|\bptc\b/, category: 'Thermistors', sub: [[/\bntc/, 'NTC'], [/\bptc/, 'PTC']] },
  {
    is: /\bkondansator\w*|\bkapasitor\w*|\bcapacitors?\b|\bmlcc\b/,
    category: 'Capacitors',
    sub: [[/\btantal/, 'Tantalum'], [/\bpolimer|\bpolymer/, 'Polymer'], [/\belektrolitik|\belectrolytic|\balumin/, 'Electrolytic'], [/\bsuper ?(cap|kap)/, 'Supercapacitor'], [/\bpolyester|\bpolypropyl|\bfilm\b|\bmk[pt]\b|\bx2\b/, 'Film'],
      [/\btrimmer|\bvariable|\bayarli/, 'Variable / Trimmer'], [/\bmlcc\b/, 'MLCC'], [SMD, 'SMD'], [/\bseramik|\bceramic|\bmercimek/, 'Ceramic']],
  },
  {
    is: /\bbobin\w*|\binductors?\b|\bchokes?\b|\benduktans\w*|\bferrit\w*/,
    category: 'Inductors',
    sub: [[/\bferrite? (bead|boncuk)/, 'Ferrite Bead'], [/\bortak mod|\bcommon mode/, 'Common Mode Choke'], [/\btoroid.*(core|nuve)|(core|nuve).*toroid/, 'Toroid Core'], [/\bferrit.*(core|nuve)/, 'Ferrite Core'], [SMD, 'SMD'], [/\bpower\b|\bguc\b/, 'Power'], [/./, 'Inductor']],
  },
  {
    is: /\bdirenc\w*|\bresistors?\b/,
    category: 'Resistors',
    sub: [[/\bnetwork|\barray|\bdizi/, 'Network / Array'], [/\bshunt|\bsont|\bcurrent sens/, 'Shunt'], [/\btas\b|\bwirewound|\btelli|\bcement/, 'Wirewound'], [SMD, 'SMD'], [/\bthi(ck|n) film/, 'SMD'], [/\bmetal film/, 'Metal Film'], [/\bkarbon|\bcarbon/, 'Carbon Film'], [/\bmetal oks/, 'Power'], [/\b1\/[248]w\b/, 'Through-Hole']],
  },
  { is: /\bkristal\w*|\bcrystals?\b|\brezonator\w*|\bresonators?\b|\bosilator\w*|\b(mhz|khz|xtal) oscillator/, category: 'Crystals', sub: [[/\btcxo/, 'TCXO'], [/\bosilat|\boscillator/, 'Oscillator (XO)'], [/\bkristal|\bcrystal/, 'Crystal'], [/./, 'Resonator']] },

  { is: /\bentegre(si)?\b|\bintegrated circuit|\b(ic|chip) *$/, category: 'ICs', sub: '' },

  // Only a value: its unit says what it is.
  { is: /\d ?[unp]f\b/, category: 'Capacitors', sub: [[SMD, 'SMD']] },
  { is: /\d ?[unm]h\b/, category: 'Inductors', sub: [[SMD, 'SMD'], [/./, 'Inductor']] },
  { is: /^\d+(\.\d+)? ?[mk]hz( ?(smd|hc-?49\S*|\d pin))*$/, category: 'Crystals', sub: '' },
  { is: /\b\d+(\.\d+)?( ?(k|m)?ohm|[kr])\b|\b\d+[kr]\d\b/, category: 'Resistors', sub: [[SMD, 'SMD'], [/\b1\/[248]w\b/, 'Through-Hole']] },
];

export const WORD_RESULTS: CategoryHit[] = RULES.flatMap((r) => (typeof r.sub === 'string' ? [r.sub] : r.sub.map(([, s]) => s)).map((subcategory) => ({ category: r.category, subcategory }))).filter((r) => r.category);

export function categorizeByDescription(text: string | null | undefined): CategoryHit | null {
  const words = foldWords(String(text ?? '').trim());
  const rule = words && RULES.find((r) => r.is.test(words) && !r.not?.test(words));
  if (!rule || !rule.category) return null;
  const subcategory = typeof rule.sub === 'string' ? rule.sub : rule.sub.find(([re]) => re.test(words))?.[1] ?? '';
  return { category: rule.category, subcategory };
}
