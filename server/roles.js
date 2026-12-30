const ROLES = {
  doppelganger: {
    id: 'doppelganger',
    name: 'Kopyacı',
    englishName: 'Doppelgänger',
    team: 'dynamic',
    maxCount: 1,
    wakeOrder: 1,
    emoji: '🎭',
    image: '/images/roles/doppelganger.jpg',
    shortDesc: 'Başka bir oyuncunun kartına bakıp onun rolüne bürünür.',
    nightPrompt: 'Bir oyuncunun kartına bak. Artık o rolsün; gerekirse aksiyonunu hemen uygula.',
    rules: 'Gece ilk uyanan roldür. Seçtiği oyuncunun kartına bakar (değiştirmez) ve o rol olur. Eğer Kâhin, Hırsız, Belalı veya Sarhoş görürse aksiyonunu hemen yapar. Kurtadam veya Mason görürse onların turunda uyanır. Hizmetkâr görürse turunun sonunda kurtadamları görür. Uykusuz görürse Uykusuz\'dan hemen sonra uyanır.'
  },
  werewolf: {
    id: 'werewolf',
    name: 'Kurtadam',
    englishName: 'Werewolf',
    team: 'werewolf',
    maxCount: 2,
    wakeOrder: 2,
    emoji: '🐺',
    image: '/images/roles/werewolf.jpg',
    shortDesc: 'Diğer kurtadamı görür. Yalnızsa ortadan 1 karta bakabilir.',
    nightPrompt: 'Diğer kurtadamları gör. Eğer tek başınaysan ortadaki 1 karta bakabilirsin.',
    rules: 'Kurtadam takımındadır. Hiçbir kurtadam ölmezse kazanırlar. Eğer oyunda tek kurtadamsa (Yalnız Kurt) ortadaki 3 karttan birine gizlice bakabilir.'
  },
  minion: {
    id: 'minion',
    name: 'Hizmetkâr',
    englishName: 'Minion',
    team: 'werewolf',
    maxCount: 1,
    wakeOrder: 3,
    emoji: '🗡️',
    image: '/images/roles/minion.jpg',
    shortDesc: 'Kurtadamları görür ama kurtadamlar onu görmez.',
    nightPrompt: 'Kurtadamların kim olduğunu gör.',
    rules: 'Kurtadam takımındadır. Kendisi ölse bile kurtadamlar yaşarsa kazanır. Oyunda hiç kurtadam yoksa (hepsi ortadaysa) kendisi dışında biri ölürse kazanır.'
  },
  mason: {
    id: 'mason',
    name: 'Mason',
    englishName: 'Mason',
    team: 'village',
    maxCount: 2,
    wakeOrder: 4,
    emoji: '🛡️',
    shortDesc: 'Diğer Mason\'un kim olduğunu bilir.',
    nightPrompt: 'Diğer Mason\'u gör. Yalnızsan diğer kart ortadadır.',
    rules: 'Köy takımındadır. Oyuna iki Mason kartı eklenir. Birbirlerinin güvenilir köylü olduğunu bilirler.'
  },
  seer: {
    id: 'seer',
    name: 'Kâhin',
    englishName: 'Seer',
    team: 'village',
    maxCount: 1,
    wakeOrder: 5,
    emoji: '🔮',
    image: '/images/roles/seer.jpg',
    shortDesc: 'Bir oyuncunun kartına veya ortadaki 2 karta bakar.',
    nightPrompt: 'Bir oyuncunun kartını veya ortadaki 2 kartı seçip gör.',
    rules: 'Köy takımındadır. Bilgi toplayarak kurtadamları ortaya çıkarmaya çalışır.'
  },
  robber: {
    id: 'robber',
    name: 'Hırsız',
    englishName: 'Robber',
    team: 'village',
    maxCount: 1,
    wakeOrder: 6,
    emoji: '🦹',
    image: '/images/roles/robber.jpg',
    shortDesc: 'Bir oyuncunun kartını çalar ve yeni kartını görür.',
    nightPrompt: 'Kartını değiştirmek istediğin bir oyuncuyu seç ve yeni kartını gör.',
    rules: 'Seçtiği oyuncuyla kartını değiştirir ve yeni kartına bakar. Artık o yeni kartın takımındadır! Kurtadamı çalarsa kurtadam olur.'
  },
  troublemaker: {
    id: 'troublemaker',
    name: 'Belalı',
    englishName: 'Troublemaker',
    team: 'village',
    maxCount: 1,
    wakeOrder: 7,
    emoji: '🃏',
    image: '/images/roles/troublemaker.jpg',
    shortDesc: 'Başka iki oyuncunun kartlarını bakmadan yer değiştirir.',
    nightPrompt: 'Yer değiştirmek istediğin 2 farklı oyuncu seç (kendi kartına dokunamazsın).',
    rules: 'Köy takımındadır. Kendi kartı hariç iki oyuncunun kartını bakmadan takas eder.'
  },
  drunk: {
    id: 'drunk',
    name: 'Sarhoş',
    englishName: 'Drunk',
    team: 'village',
    maxCount: 1,
    wakeOrder: 8,
    emoji: '🍺',
    image: '/images/roles/drunk.jpg',
    shortDesc: 'Kartını ortadan bir kartla bakmadan değiştirir.',
    nightPrompt: 'Ortadan değiştirmek istediğin 1 kart seç (yeni rolünü göremezsin).',
    rules: 'Kendi kartını ortadaki kartlardan biriyle bakmadan değiştirir. Oyun sonundaki yeni takımına göre kazanır veya kaybeder.'
  },
  insomniac: {
    id: 'insomniac',
    name: 'Uykusuz',
    englishName: 'Insomniac',
    team: 'village',
    maxCount: 1,
    wakeOrder: 9,
    emoji: '👁️',
    image: '/images/roles/insomniac.jpg',
    shortDesc: 'Gece sonunda kendi kartına bakıp değişip değişmediğini görür.',
    nightPrompt: 'Gece sonunda önündeki kartı kontrol et.',
    rules: 'Köy takımındadır. Tüm takaslar bittikten sonra kendi kartına bakarak hâlâ Uykusuz olup olmadığını kontrol eder.'
  },
  villager: {
    id: 'villager',
    name: 'Köylü',
    englishName: 'Villager',
    team: 'village',
    maxCount: 3,
    wakeOrder: null,
    emoji: '🌾',
    image: '/images/roles/villager.jpg',
    shortDesc: 'Özel gücü yoktur. Tartışmada çıkarım yapar.',
    nightPrompt: null,
    rules: 'Köy takımındadır. Gece uyanmaz. Gündüz tartışmasında yalan söyleyenleri yakalamaya çalışır.'
  },
  hunter: {
    id: 'hunter',
    name: 'Avcı',
    englishName: 'Hunter',
    team: 'village',
    maxCount: 1,
    wakeOrder: null,
    emoji: '🏹',
    image: '/images/roles/hunter.jpg',
    shortDesc: 'Oylamada ölürse, oy verdiği kişi de onunla birlikte ölür.',
    nightPrompt: null,
    rules: 'Köy takımındadır. Gece uyanmaz. Eğer oylamada elenirse işaret ettiği (oy verdiği) oyuncu da elenir.'
  },
  tanner: {
    id: 'tanner',
    name: 'Tabakçı',
    englishName: 'Tanner',
    team: 'tanner',
    maxCount: 1,
    wakeOrder: null,
    emoji: '🪦',
    image: '/images/roles/tanner.jpg',
    shortDesc: 'Tek başınadır. Yalnızca oylamada kendisi ölürse kazanır.',
    nightPrompt: null,
    rules: 'Hiçbir takıma bağlı değildir. Ölmeyi ister. Ölürse kazanır; kurtadam takımı kaybeder.'
  }
};

// Default balanced presets for player count N (always N + 3 cards)
const DEFAULT_PRESETS = {
  3: ['werewolf', 'werewolf', 'seer', 'robber', 'troublemaker', 'villager'],
  4: ['werewolf', 'werewolf', 'seer', 'robber', 'troublemaker', 'drunk', 'insomniac'],
  5: ['werewolf', 'werewolf', 'minion', 'seer', 'robber', 'troublemaker', 'drunk', 'insomniac'],
  6: ['werewolf', 'werewolf', 'minion', 'mason', 'mason', 'seer', 'robber', 'troublemaker', 'insomniac'],
  7: ['werewolf', 'werewolf', 'minion', 'mason', 'mason', 'seer', 'robber', 'troublemaker', 'drunk', 'insomniac'],
  8: ['werewolf', 'werewolf', 'minion', 'mason', 'mason', 'seer', 'robber', 'troublemaker', 'drunk', 'insomniac', 'tanner'],
  9: ['werewolf', 'werewolf', 'minion', 'mason', 'mason', 'seer', 'robber', 'troublemaker', 'drunk', 'insomniac', 'hunter', 'tanner'],
  10: ['doppelganger', 'werewolf', 'werewolf', 'minion', 'mason', 'mason', 'seer', 'robber', 'troublemaker', 'drunk', 'insomniac', 'hunter', 'tanner']
};

const NIGHT_SEQUENCE = [
  'doppelganger',
  'werewolf',
  'minion',
  'mason',
  'seer',
  'robber',
  'troublemaker',
  'drunk',
  'insomniac'
];

const ALL_ROLE_IDS = Object.keys(ROLES);

function getPresetForCount(count) {
  const clamped = Math.max(3, Math.min(10, count));
  return [...DEFAULT_PRESETS[clamped]];
}

function getEffectiveTeam(roleId, doppelgangerCopiedRole = null) {
  if (roleId === 'doppelganger' && doppelgangerCopiedRole) {
    return ROLES[doppelgangerCopiedRole]?.team || 'village';
  }
  return ROLES[roleId]?.team || 'village';
}

function getRoleDisplayName(roleId, doppelgangerCopiedRole = null) {
  if (roleId === 'doppelganger' && doppelgangerCopiedRole) {
    return `Kopyacı (${ROLES[doppelgangerCopiedRole]?.name || ''})`;
  }
  return ROLES[roleId]?.name || roleId;
}

module.exports = {
  ROLES,
  DEFAULT_PRESETS,
  NIGHT_SEQUENCE,
  ALL_ROLE_IDS,
  getPresetForCount,
  getEffectiveTeam,
  getRoleDisplayName
};
