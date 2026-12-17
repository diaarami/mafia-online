'use strict';
// تعريف الأدوار — يُستخدم في السيرفر فقط (الواجهة لديها نسخة نصية للعرض)
const ROLES = {
  mafia:     { team: 'mafia', name: 'المافيا',          night: 'kill' },
  doctor:    { team: 'town',  name: 'الدكتور',          night: 'save' },
  detective: { team: 'town',  name: 'المحقق',           night: 'investigate' },
  citizen:   { team: 'town',  name: 'المواطن',          night: null },
  sniper:    { team: 'town',  name: 'القناص',           night: 'shoot' },
  mayor:     { team: 'town',  name: 'العمدة',           night: null },
  bodyguard: { team: 'town',  name: 'الحارس الشخصي',    night: 'guard' },
  joker:     { team: 'joker', name: 'الجوكر',           night: null },
};
const SPECIAL_ORDER = ['doctor', 'detective', 'bodyguard', 'sniper', 'mayor', 'joker'];

module.exports = { ROLES, SPECIAL_ORDER };
