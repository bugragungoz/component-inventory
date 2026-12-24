import { describe, expect, it } from 'vitest';
import { categorizeSuggestions, type BulkPart } from '../bulk';

const R = 'Resistors', P = 'Potentiometers', TH = 'Thermistors', V = 'Varistors', C = 'Capacitors', L = 'Inductors', TF = 'Transformers', T = 'Transistors', SCR = 'Thyristors', D = 'Diodes', LED = 'LEDs', I = 'ICs',
  MCU = 'Microcontrollers', S = 'Sensors', RL = 'Relays', CN = 'Connectors', X = 'Crystals', SW = 'Switches', M = 'Modules', ME = 'Mechanical', CO = 'Consumables';
/** A name as a shop writes it, the categories that are right for it, and what its subcategory has to be. */
const NAMES: Array<[string, string[], RegExp?]> = [
  ['10K 1/4W Direnç', [R]], ['4.7K 1/4W %5 Karbon Film Direnç', [R]], ['220 Ohm 1/4W Direnç', [R]], ['1M 1/4W Direnç', [R]], ['100R 2W Metal Oksit Direnç', [R]], ['0.1R 5W Taş Direnç', [R]], ['91K 603 SMD Direnç', [R]], ['10K 0805 SMD Direnç %1', [R]],
  ['10K Potansiyometre', [P]], ['10K 3296W Trimpot Çok Turlu', [P]], ['100K Lineer Mono Potansiyometre', [P]], ['10K NTC Termistör', [TH]], ['14D471K Varistör', [V]],
  ['100nF 50V Seramik Kondansatör', [C], /ceramic/i], ['22pF Mercimek Kondansatör', [C], /ceramic/i], ['10uF 50V Elektrolitik Kondansatör', [C], /electrolytic/i], ['1000uF 25V Elektrolitik Kondansatör', [C], /electrolytic/i], ['100nF 0805 SMD Kondansatör', [C]], ['0805 100nF 50V SMD Kondansatör', [C]],
  ['10uF 16V Tantal Kondansatör', [C], /tantal/i], ['100nF 275V X2 Polyester Kondansatör', [C], /film|poly|x2/i], ['470uF 16V Kondansatör', [C], /electrolytic|^$/i], ['100uH Bobin', [L]], ['10uH SMD Bobin', [L]], ['47uH 3A Toroid Bobin', [L]], ['220V 12V 5VA Trafo', [TF]], ['12V 1A Şebeke Trafosu', [TF]],
  ['BC547 NPN Transistör', [T], /npn/i], ['BC547B', [T], /npn/i], ['BC557 PNP Transistör', [T], /pnp/i], ['BC337-40 NPN Transistör', [T], /npn/i], ['BC327-25 PNP Transistör', [T], /pnp/i], ['BC558B', [T], /pnp/i], ['BC857B', [T], /pnp/i], ['BC237B', [T], /npn/i], ['BD138', [T], /pnp/i], ['BD241C', [T], /npn/i], ['TIP42C', [T], /pnp/i],
  ['2N2222A NPN Transistör', [T], /npn/i], ['TIP120 Darlington Transistör', [T]], ['IRFZ44N N Kanal Mosfet', [T], /mosfet|n-ch/i], ['AO3400 SMD N Mosfet SOT-23', [T]], ['SI2302 Mosfet', [T]], ['IRF520 Mosfet Sürücü Modülü', [M]],
  ['BT136-600E Triyak', [SCR]], ['BTA16-600B Triyak', [SCR]], ['BT151-500R Tristör', [SCR]], ['MCR100-6 SCR', [SCR]], ['DB3 Diyak', [SCR, D]],
  ['1N4007 Diyot', [D]], ['1N4148 Sinyal Diyotu', [D]], ['1N5819 Schottky Diyot', [D], /schottky/i], ['5.1V 1/2W Zener Diyot', [D], /zener/i], ['BZX55C12 Zener Diyot', [D], /zener/i], ['KBP307 Köprü Diyot', [D], /bridge/i], ['2W10 Köprü Diyot', [D], /bridge/i], ['P6KE18CA TVS Diyot', [D], /tvs/i],
  ['5mm Kırmızı LED', [LED]], ['3mm Yeşil Led', [LED]], ['5mm RGB LED Ortak Katot', [LED]], ['0805 SMD LED Beyaz', [LED]], ['0603 LED Kırmızı', [LED]], ['WS2812B Adreslenebilir LED', [LED]], ['5V RGB Şerit LED', [LED]], ['7 Segment Display Ortak Anot', [LED, M]],
  ['16x2 LCD Ekran Mavi', [M]], ['0.96 inch OLED Ekran I2C', [M]], ['SSD1306 OLED Display Module 128x64', [M]],
  ['LM358 Op-Amp', [I]], ['LM358N Entegre', [I]], ['NE555 Zamanlayıcı Entegresi', [I]], ['LM7805 5V Voltaj Regülatörü', [I]], ['L7812CV Voltaj Regülatörü', [I]], ['LM317T Ayarlı Regülatör', [I]], ['AMS1117-3.3 Regülatör', [I]], ['74HC595 Shift Register', [I]], ['74HC04', [I]], ['CD4017BE', [I]],
  ['ULN2003APG', [I]], ['L293D Motor Sürücü Entegresi', [I]], ['PC817 Optokuplör', [I], /opto/i], ['MOC3021 Optotriyak', [I], /opto/i], ['24C256 EEPROM', [I]], ['MAX232', [I]], ['MAX485', [I]], ['TL431', [I]], ['TPS5430DDAR', [I]], ['TPS54331DR', [I]], ['TPS61088RHLR', [I]], ['LM393 Karşılaştırıcı', [I]], ['LM350T Ayarlı Regülatör 3A', [I]], ['LM3524N PWM Kontrol Entegresi', [I]],
  ['TS5A3157DBVR Analog Anahtar', [I]], ['TS922IDT', [I]], ['DG408DJ', [I]], ['W25Q64JVSSIQ', [I]], ['CH340G', [I]], ['TXB0104PWR', [I]], ['UC3843 PWM Entegresi', [I]], ['TDA2030A Ses Amplifikatörü', [I]], ['ICL7107 Voltmetre Entegresi', [I]], ['DS1307 RTC Entegresi', [I]],
  ['LM2596 Ayarlı Voltaj Regülatör Modülü', [M]], ['MP1584 Mini DC-DC Voltaj Düşürücü Modül', [M]], ['L298N Motor Sürücü Kartı', [M]], ['A4988 Step Motor Sürücü Kartı', [M]], ['TP4056 Lityum Pil Şarj Modülü', [M]], ['5V 1 Kanal Röle Modülü', [M, RL]], ['HC-05 Bluetooth Modülü', [M]], ['NRF24L01 Kablosuz Modül', [M]], ['RC522 RFID Kart Okuyucu Modül', [M]],
  ['CP2102 USB TTL Dönüştürücü Modül', [M]], ['MCP2515 CAN Bus Modülü', [M]], ['XL6009 Voltaj Yükseltici Modül', [M]], ['Mikro SD Kart Modülü', [M]],
  ['ATMEGA328P-PU', [MCU]], ['ATTINY85-20PU', [MCU]], ['STM32F103C8T6', [MCU]], ['PIC16F877A-I/P', [MCU]], ['PIC16F628A Mikrodenetleyici', [MCU]], ['ESP32-WROOM-32D Modül', [MCU, M]], ['ESP32 Devkit V1 Geliştirme Kartı', [MCU, M]], ['NodeMCU V3 ESP8266', [MCU, M]], ['Arduino Uno R3 Klon', [MCU, M]], ['Arduino Nano V3 CH340', [MCU, M]], ['Raspberry Pi Pico', [MCU, M]],
  ['HC-SR04 Ultrasonik Mesafe Sensörü', [S, M]], ['DHT11 Sıcaklık ve Nem Sensörü', [S, M]], ['DS18B20 Sıcaklık Sensörü', [S]], ['LM35DZ Sıcaklık Sensörü', [S]], ['MPU6050 İvme ve Gyro Sensörü', [S, M]], ['BMP280 Basınç Sensörü', [S, M]], ['HC-SR501 PIR Hareket Sensörü', [S, M]], ['LDR 5mm Işık Sensörü', [S, R]], ['MQ-2 Gaz Sensörü', [S, M]], ['ACS712 20A Akım Sensörü', [S, M]], ['TCRT5000 Kızılötesi Sensör', [S]],
  ['SRD-05VDC-SL-C 5V Röle', [RL]], ['12V Röle 5 Pin', [RL]], ['16MHz Kristal', [X]], ['32.768kHz Saat Kristali', [X]], ['20mH Bobin', [L]], ['16mH Ortak Mod Bobin', [L]],
  ['6x6x5mm Tact Buton', [SW]], ['12x12mm Buton', [SW]], ['SS12D00 Sürgülü Anahtar', [SW]], ['MTS-101 Toggle Switch', [SW]], ['1x40 Erkek Pin Header 2.54mm', [CN]], ['1x40 Dişi Header', [CN]], ['2 Pin 5.08mm Klemens', [CN]], ['KF301-2P Klemens', [CN]], ['JST XH 2.54mm 4 Pin Konnektör', [CN]], ['DC Barrel Jack 5.5x2.1mm', [CN]], ['USB Type-C Dişi Konnektör', [CN]], ['16 Pin DIP Soket', [CN]], ['DB37 Dişi Konnektör', [CN]], ['Çıkarılabilir Terminal Blok 3P (Removable)', [CN]],
  ['Lehim Teli 0.75mm 100gr', [CO]], ['Isıyla Daralan Makaron 3mm', [CO, ME]], ['TO-220 Alüminyum Soğutucu', [ME]], ['M3 10mm Metal Distans', [ME]], ['Akım Trafosu 5A', [TF, S]], ['Akıllı Ev Röle Kartı', [M, RL]],
  ['RC0805FR-0710KL', [R]], ['ERJ-6ENF1002V', [R]], ['CFR-25JB-52-10K', [R]], ['CL21B104KBCNNNC', [C]], ['GRM188R71H104KA93D', [C]], ['LQH32CN100K23L', [L]], ['SMBJ12CA', [D]], ['BAT54S', [D]], ['MMBT3904', [T]], ['2N7002', [T]], ['BSS138', [T]], ['TLP785GB', [I]],
  ['10k Ohm 1% 0805 Thick Film Resistor', [R]], ['100nF 50V X7R 0805 MLCC', [C]], ['Ceramic Capacitor 22pF 50V', [C], /ceramic/i], ['Electrolytic Capacitor 470uF 35V', [C], /electrolytic/i], ['Tactile Switch 6x6x6mm', [SW]], ['0603 Green LED 525nm', [LED]], ['Minimum Load Resistor 47R 10W', [R]],
];

const stored = (p: Partial<BulkPart>): BulkPart => ({ id: 1, part_code: '', category: '', subcategory: '', description: '', manufacturer: '', package: '', notes: '', datasheet_url: '', quantity: 1, ...p });
const isCode = (word: string) => /^[A-Z0-9][A-Z0-9/+.-]{3,}$/.test(word) && /[A-Z]/.test(word) && /\d/.test(word) && !/^\d+([.,]\d+)?(K|R|M|V|A|W|NF|UF|PF|UH|MH|MM|HZ|MHZ|KHZ|VA)$/i.test(word);

/** The two ways a shop name ends up in the inventory: whole as the code, or as code and description. */
const WAYS: Array<[string, (name: string) => BulkPart]> = [
  ['the whole name as the code', (name) => stored({ part_code: name })],
  ['the code, and the name as the description', (name) => stored({ part_code: name.split(' ').find(isCode) ?? name, description: name })],
];

describe.each(WAYS)('names of shops, %s', (_, part) => {
  const answers = NAMES.map(([name, want, sub]) => {
    const s = categorizeSuggestions([part(name)])[0];
    if (s?.kind !== 'categorize') return { name, right: false, wrong: false, sure: false, said: 'nothing' };
    const right = want.includes(s.category) && (!sub || !s.subcategory || sub.test(s.subcategory));
    return { name, right, wrong: !right, sure: s.confidence === 'high', said: `${s.category} / ${s.subcategory}` };
  });

  it('never calls a wrong answer sure', () => {
    expect(answers.filter((a) => a.wrong && a.sure)).toEqual([]);
  });

  it('knows them', () => {
    expect(answers.filter((a) => !a.right).map((a) => `${a.name}: ${a.said}`)).toEqual([]);
  });
});
