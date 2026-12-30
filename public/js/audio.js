// Subtle Web Audio synthesizer + optional vibration + Turkish Web Speech API narrator
const NARRATION_LINES = {
  deal: 'Roller dağıtıldı. Herkes kartına gizlice baksın ve hazır olsun.',
  night_start: 'Gece çöküyor. Herkes gözlerini kapatsın.',
  morning: 'Herkes uyansın! Sabah oldu, tartışma başladı.',
  voting: 'Oylama başladı. Herkes elenmesini istediği kişiyi seçsin.',
  results: 'Oylama bitti! Sonuçlar açıklanıyor.'
};

const ROLE_NARRATION = {
  doppelganger: 'Kopyacı, uyan ve bir oyuncunun kartına bak.',
  werewolf: 'Kurtadamlar, uyanın. Birbirinizi görün. Yalnız kurtsanız ortadan bir karta bakabilirsiniz.',
  minion: 'Hizmetkâr, uyan ve kurtadamların kim olduğunu gör.',
  mason: 'Masonlar, uyanın ve birbirinizi görün.',
  seer: 'Kâhin, uyan. Bir oyuncunun kartına veya ortadaki iki karta bak.',
  robber: 'Hırsız, uyan. İstersen bir oyuncunun kartını çal ve yeni kartına bak.',
  troublemaker: 'Belalı, uyan. İstersen başka iki oyuncunun kartını yer değiştir.',
  drunk: 'Sarhoş, uyan. Kartını ortadan bir kartla bakmadan değiştir.',
  insomniac: 'Uykusuz, uyan ve kartını kontrol et.',
  doppelganger_insomniac: 'Kopyacı Uykusuz, uyan ve kartını kontrol et.'
};

class SoundFX {
  constructor() {
    this.ctx = null;
    this.enabled = localStorage.getItem('onuw_sound') !== '0';
    // Voice narrator defaults to null (auto-enabled only for host to avoid echo in same room)
    const savedVoice = localStorage.getItem('onuw_voice');
    this.voiceEnabled = savedVoice === null ? null : savedVoice === '1';
    this.turkishVoice = null;

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const pickVoice = () => {
        const voices = window.speechSynthesis.getVoices() || [];
        this.turkishVoice =
          voices.find(v => v.lang && v.lang.toLowerCase().startsWith('tr-tr')) ||
          voices.find(v => v.lang && v.lang.toLowerCase().startsWith('tr')) ||
          null;
      };
      pickVoice();
      if (window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.onvoiceschanged = pickVoice;
      }
    }
  }

  ensure() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  isVoiceActive(isHost = false) {
    if (this.voiceEnabled === null) return !!isHost;
    return this.voiceEnabled;
  }

  toggle() {
    this.enabled = !this.enabled;
    localStorage.setItem('onuw_sound', this.enabled ? '1' : '0');
    return this.enabled;
  }

  toggleVoice(isHost = false) {
    const next = !this.isVoiceActive(isHost);
    this.voiceEnabled = next;
    localStorage.setItem('onuw_voice', next ? '1' : '0');
    if (!next && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    } else if (next) {
      this.speak('Sesli anlatıcı aktif.', true);
    }
    return next;
  }

  speak(text, force = false, isHost = false) {
    if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (!force && !this.isVoiceActive(isHost)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'tr-TR';
      utter.rate = 0.96;
      utter.pitch = 0.95;
      if (this.turkishVoice) utter.voice = this.turkishVoice;
      window.speechSynthesis.speak(utter);
    } catch (_) {}
  }

  vibrate(pattern) {
    if (this.enabled && navigator.vibrate) {
      try { navigator.vibrate(pattern); } catch (_) {}
    }
  }

  playTone(freq, duration = 0.28, type = 'sine', gainVal = 0.06, delay = 0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  play(type, meta = {}) {
    const isHost = !!meta.isHost;
    switch (type) {
      case 'deal':
        this.playTone(293.66, 0.22, 'triangle', 0.05, 0);
        this.playTone(369.99, 0.28, 'triangle', 0.05, 0.09);
        this.vibrate(30);
        this.speak(NARRATION_LINES.deal, false, isHost);
        break;
      case 'night_start':
        this.playTone(196.0, 0.9, 'sine', 0.06, 0);
        this.playTone(146.83, 1.1, 'sine', 0.05, 0.15);
        this.vibrate([40, 60, 40]);
        this.speak(NARRATION_LINES.night_start, false, isHost);
        break;
      case 'night_step': {
        this.playTone(329.63, 0.35, 'sine', 0.035, 0);
        const line = ROLE_NARRATION[meta.stepId] || (meta.role ? `${meta.role}, uyan.` : '');
        if (line) this.speak(line, false, isHost);
        break;
      }
      case 'your_turn':
        this.playTone(440, 0.22, 'triangle', 0.06, 0);
        this.playTone(554.37, 0.32, 'triangle', 0.06, 0.12);
        this.vibrate([60, 40, 80]);
        break;
      case 'morning':
        this.playTone(392.0, 0.45, 'triangle', 0.06, 0);
        this.playTone(493.88, 0.45, 'triangle', 0.06, 0.14);
        this.playTone(587.33, 0.7, 'triangle', 0.07, 0.28);
        this.vibrate([80, 50, 120]);
        this.speak(NARRATION_LINES.morning, false, isHost);
        break;
      case 'voting':
        this.playTone(246.94, 0.35, 'sawtooth', 0.03, 0);
        this.playTone(220.0, 0.5, 'triangle', 0.05, 0.16);
        this.vibrate([100, 40, 100]);
        this.speak(NARRATION_LINES.voting, false, isHost);
        break;
      case 'results':
        this.playTone(293.66, 0.35, 'triangle', 0.06, 0);
        this.playTone(440.0, 0.35, 'triangle', 0.06, 0.15);
        this.playTone(587.33, 0.8, 'triangle', 0.07, 0.3);
        this.vibrate([50, 50, 140]);
        this.speak(NARRATION_LINES.results, false, isHost);
        break;
      default:
        break;
    }
  }
}

window.soundFX = new SoundFX();
