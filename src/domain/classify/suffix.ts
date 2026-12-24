/**
 * Part numbers are a type and an ending: LM358 + DR. The ending says how the part is packed and
 * graded, so what is known about the type holds for the longer code too. That is only so when the
 * ending is one of these: LM350T is no LM35 and 74LS107 is no 74LS10, however alike they start.
 */

/** Grade, then package, then reel and lead-free marks. A low-power "L" (LM317LZ) is another part. */
const COMMON = /^(?:A|B|C|I|AC|AI|BC)?(?:N|NE|P|PE|D|DE|DG|DGK|DW|DB|DBV|DBZ|DCK|DDA|PW|PWP|T|CT|CV|CZ|BT|DZ|LP|CP|CN|CM|CD|KC|KCS|KCT|KTT|S|SM|M|MX|MM|MP|BE|BM|BF|EN|NT)?(?:R|RL|RLR|TR|TRL|TRPBF|T1|T3|T1G|T3G|G|G4|E4|RG4|RE4|TG4|TE4|RLRA|RLRAG|TA|TF|TFR|BU|X|96|13TR)?(?:PBF|NOPB)?\+?$/;

/** Endings that mean something only behind these types. */
const OF_TYPE: Array<[RegExp, RegExp]> = [
  [/^1N/, /^W?S?(?:T|TP|TR|G|F|TAP)?$/],
  [/^(?:BC|BD)\d{3}$/, /^(?:[ABC]|6|10|16|25|40)(?:G|TA|TF|TFR|BU|STU|ZL1G)?$/],
  [/^(?:ATMEGA|ATTINY)/, /^A?(?:\d{2})?(?:PU|PN|PI|AU|AN|AUR|MU|MUR|MN|MMU|SU|SUR|SN|SSU|SSN)$/],
  [/^STM32/, /^[THU][67](?:TR)?$/],
  [/^(?:PIC|MCP)/, /^T?[IE]\/(?:P|SP|SO|SS|SL|SN|MS|ST|ML|MF|PT|OT)$/],
  [/^MAX/, /^[CEI][PSWNUA][ADEGPUW]\+?T?$/],
  [/^SRD/, /^SL[ABC]$/],
  [/^(?:4N|6N|MOC|PC8|TLP|EL)/, /^(?:[A-D]|M|S|SM|SDM|SR2M|X|XM|TM)$/],
  [/^IRF/, /^(?:S|L)?(?:PBF|TRPBF|TRLPBF|STRLPBF)?$/],
];

export function isVariantOf(type: string, code: string): boolean {
  if (type.length < 4 || !code.startsWith(type)) return false;
  const ending = code.slice(type.length);
  return COMMON.test(ending) || OF_TYPE.some(([types, endings]) => types.test(type) && endings.test(ending));
}

/** Endings that say "through hole", so the package of the plain type holds for them as well. */
const THROUGH_HOLE = /^(?:A|B|C|I|AC|AI|BC)?(?:N|NE|P|PE|T|CT|CV|CP|CN|BE|E|)(?:G|E4|G4)?(?:PBF|NOPB)?$|^A?(?:\d{2})?P[UN]$|^[IE]\/S?P$|^[CEI]P[ADEGPUW]\+?$|^[ABC]?(?:6|10|16|25|40)?$/;

export function keepsPackage(type: string, code: string): boolean {
  const ending = code.slice(type.length);
  return /^STM32/.test(type) ? ending.startsWith('T') : THROUGH_HOLE.test(ending);
}
