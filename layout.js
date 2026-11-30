// تخطيط السفينة المشترك بين الخادم والمتصفح
(function (root) {
  const H = 3.4; // ارتفاع السقف
  const rooms = [
    { id: 'corr', name: 'الممر', x0: -2, x1: 2, z0: -18, z1: 20, floor: [0.22, 0.24, 0.28] },
    { id: 'cock', name: 'غرفة القيادة', x0: -7, x1: 7, z0: -28, z1: -18, floor: [0.18, 0.22, 0.3], light: [0.5, 0.7, 1.0] },
    { id: 'nav', name: 'غرفة الملاحة', x0: -10, x1: -2, z0: -16, z1: -8, floor: [0.16, 0.24, 0.24], light: [0.3, 1.0, 0.8] },
    { id: 'power', name: 'غرفة الكهرباء', x0: -10, x1: -2, z0: -6, z1: 2, floor: [0.25, 0.23, 0.16], light: [1.0, 0.85, 0.3] },
    { id: 'lab', name: 'المختبر', x0: -10, x1: -2, z0: 4, z1: 12, floor: [0.2, 0.26, 0.2], light: [0.6, 1.0, 0.6] },
    { id: 'store', name: 'مخزن الأدوات', x0: 2, x1: 10, z0: -16, z1: -8, floor: [0.24, 0.2, 0.17], light: [1.0, 0.75, 0.5] },
    { id: 'crew', name: 'غرف الطاقم', x0: 2, x1: 10, z0: -6, z1: 4, floor: [0.22, 0.18, 0.26], light: [0.9, 0.6, 1.0] },
    { id: 'lock', name: 'منطقة الخروج', x0: 2, x1: 10, z0: 6, z1: 12, floor: [0.2, 0.2, 0.2], light: [1.0, 0.5, 0.3] },
    { id: 'eng', name: 'غرفة المحركات', x0: -8, x1: 8, z0: 20, z1: 31, floor: [0.26, 0.18, 0.16], light: [1.0, 0.5, 0.25] },
  ];
  // الأبواب: axis = المحور الذي يمتد عليه الباب
  const doors = [
    { id: 0, x: 0, z: -18, axis: 'x', room: 'cock' },
    { id: 1, x: -2, z: -12, axis: 'z', room: 'nav' },
    { id: 2, x: -2, z: -2, axis: 'z', room: 'power' },
    { id: 3, x: -2, z: 8, axis: 'z', room: 'lab' },
    { id: 4, x: 2, z: -12, axis: 'z', room: 'store' },
    { id: 5, x: 2, z: -1, axis: 'z', room: 'crew' },
    { id: 6, x: 2, z: 9, axis: 'z', room: 'lock' },
    { id: 7, x: 0, z: 20, axis: 'x', room: 'eng' },
  ];
  const DOOR_W = 2.4;
  const stations = {
    PILOT: { x: 0, z: -25.6, yaw: 0, name: 'الطيار', icon: 'pilot' },
    NAV: { x: -8.9, z: -12, yaw: Math.PI / 2, name: 'الملاح', icon: 'radar' },
    POWER: { x: -8.9, z: -2.5, yaw: Math.PI / 2, name: 'مسؤول الطاقة', icon: 'power' },
    ENGINEER: { x: 6.9, z: 23, yaw: -Math.PI / 2, name: 'المهندس', icon: 'wrench' },
  };
  // yaw هنا = الاتجاه الذي ينظر إليه اللاعب عند الجلوس (0 = -z)
  const fixtures = {
    lever: { x: -9.6, z: 0.6, name: 'قاطع الكهرباء' },
    tank: { x: -5, z: 28.5, name: 'خزان الوقود' },
    radar: { x: -6, z: -15.5, name: 'وحدة الرادار' },
    core: { x: 0, z: 27, name: 'المحرك الرئيسي' },
    airlockDoor: { x: 10, z: 9, name: 'باب الفضاء' },
  };
  const firePts = [
    { x: -6, z: 8, room: 'lab' }, { x: 3, z: 25, room: 'eng' }, { x: 6, z: -2, room: 'crew' },
    { x: 0, z: 5, room: 'corr' }, { x: -6, z: -4, room: 'power' }, { x: 6, z: -11, room: 'store' },
    { x: 4, z: -21, room: 'cock' },
  ];
  const leakPts = [
    { x: 1.6, z: -6, room: 'corr' }, { x: -9.6, z: 10, room: 'lab' }, { x: 9.6, z: 7.5, room: 'lock' },
    { x: 6.6, z: -23, room: 'cock' }, { x: 9.6, z: 2, room: 'crew' }, { x: -1.6, z: 15, room: 'corr' },
  ];
  const itemSpawns = [
    { type: 'banana', x: 5, z: 0 }, { type: 'banana', x: 0.5, z: -3 }, { type: 'banana', x: -5, z: 22 }, { type: 'duck', x: -5, z: 10 },
    { type: 'ext', x: 4.5, z: -15 }, { type: 'ext', x: 5.4, z: -15 }, { type: 'ext', x: -5.5, z: -19.5 }, { type: 'ext', x: -6, z: 21.5 },
    { type: 'wrench', x: 7, z: -15 }, { type: 'wrench', x: 8, z: -15 }, { type: 'wrench', x: 5, z: 22 },
    { type: 'fuse', x: 4.5, z: -9 }, { type: 'fuse', x: 5.5, z: -9 }, { type: 'fuse', x: 6.5, z: -9 },
  ];
  const fuelSpawns = [{ x: 5, z: 8 }, { x: 6.5, z: 10.5 }, { x: 8, z: 8 }, { x: 7, z: 7 }];
  const spawns = [{ x: 0, z: -4 }, { x: 0, z: 0 }, { x: 0, z: 4 }, { x: 0, z: -8 }];
  const ITEM = {
    ext: { name: 'طفاية حريق', fixes: ['fire'] },
    wrench: { name: 'مفتاح ربط', fixes: ['leak', 'engine', 'radar'] },
    fuse: { name: 'فيوز', fixes: ['nav'] },
    fuel: { name: 'خلية وقود', fixes: [] },
    banana: { name: 'قشرة موز', fixes: [] },
    duck: { name: 'بطة مطاط', fixes: [] },
  };
  const FAULT = {
    fire: { name: 'حريق', tool: 'ext' },
    leak: { name: 'تسرب أكسجين', tool: 'wrench' },
    radar: { name: 'عطل الرادار', tool: 'wrench' },
    engine: { name: 'عطل المحرك', tool: 'wrench' },
    nav: { name: 'تلف نظام الملاحة', tool: 'fuse' },
    breaker: { name: 'انقطاع الكهرباء', tool: null },
  };
  const L = { H, rooms, doors, DOOR_W, stations, fixtures, firePts, leakPts, itemSpawns, fuelSpawns, spawns, ITEM, FAULT };
  if (typeof module !== 'undefined') module.exports = L; else root.LAYOUT = L;
})(this);
