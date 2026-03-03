import './index.css';
import * as icons from 'lucide';

// Constants
const GAME_COLORS = [
  '#EF4444', // red-500
  '#10B981', // emerald-500
  '#3B82F6', // blue-500
  '#F59E0B', // amber-500
  '#8B5CF6', // violet-500
  '#EC4899', // pink-500
  '#06B6D4', // cyan-500
  '#F97316', // orange-500
];

// Types
type GameStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'gameOver';
type GameMode = 'avoid' | 'target';

interface GameState {
  score: number;
  highScore: number;
  status: GameStatus;
  mode: GameMode;
  difficulty: number;
  dangerColor: string | null;
  buttonColors: (string | null)[];
  isLandscapeForced: boolean;
}

// Sound Manager
class SoundManager {
  private static instance: SoundManager;
  private audioCtx: AudioContext | null = null;

  private constructor() {}

  public static getInstance(): SoundManager {
    if (!SoundManager.instance) {
      SoundManager.instance = new SoundManager();
    }
    return SoundManager.instance;
  }

  private init() {
    if (!this.audioCtx) {
      this.audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  public play(type: 'tap' | 'success' | 'fail' | 'start' | 'warn') {
    const ctx = this.init();
    const frequencies = {
      tap: 600,
      success: 1200,
      fail: 150,
      start: 800,
      warn: 400
    };

    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscillator.type = type === 'fail' ? 'sawtooth' : type === 'warn' ? 'triangle' : 'sine';
    oscillator.frequency.setValueAtTime(frequencies[type], ctx.currentTime);
    
    if (type === 'success') {
      oscillator.frequency.exponentialRampToValueAtTime(1800, ctx.currentTime + 0.05);
    }

    gainNode.gain.setValueAtTime(0.08, ctx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.12);

    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);

    oscillator.start();
    oscillator.stop(ctx.currentTime + 0.12);
  }
}

// Game Logic
class BoppoGame {
  private state: GameState = {
    score: 0,
    highScore: parseInt(localStorage.getItem('boppo-high-score') || '0'),
    status: 'idle',
    mode: 'avoid',
    difficulty: 1,
    dangerColor: null,
    buttonColors: Array(10).fill(null),
    isLandscapeForced: localStorage.getItem('boppo-force-landscape') === 'true',
  };

  private buttonTimeouts: (number | null)[] = Array(10).fill(null);
  private spawnInterval: number | null = null;
  private soundManager = SoundManager.getInstance();

  // DOM Elements
  private elements = {
    appRoot: document.getElementById('app-root')!,
    highScore: document.getElementById('high-score')!,
    currentScore: document.getElementById('current-score')!,
    gameGrid: document.getElementById('game-grid')!,
    modeIndicator: document.getElementById('mode-indicator-container')!,
    intensityContainer: document.getElementById('intensity-container')!,
    intensityBars: document.getElementById('intensity-bars')!,
    intensityLabel: document.getElementById('intensity-label')!,
    idleActions: document.getElementById('idle-actions')!,
    loadingOverlay: document.getElementById('loading-overlay')!,
    loadingPercent: document.getElementById('loading-percent')!,
    loadingBar: document.getElementById('loading-bar')!,
    pauseOverlay: document.getElementById('pause-overlay')!,
    gameoverOverlay: document.getElementById('gameover-overlay')!,
    gameoverReason: document.getElementById('gameover-reason')!,
    finalScore: document.getElementById('final-score')!,
    pauseBtn: document.getElementById('pause-btn')!,
    homeBtn: document.getElementById('home-btn')!,
    layoutToggle: document.getElementById('layout-toggle')!,
  };

  constructor() {
    this.initGrid();
    this.setupEventListeners();
    this.applyForcedLayout();
    this.updateUI();
  }

  private getIcon(name: string, size: number = 16, className: string = '') {
    // @ts-ignore
    const icon = icons[name];
    if (!icon) return '';
    return icons.createElement(icon).outerHTML.replace('<svg', `<svg class="${className}" width="${size}" height="${size}"`);
  }

  private initGrid() {
    this.elements.gameGrid.innerHTML = '';
    for (let i = 0; i < 10; i++) {
      const btn = document.createElement('button');
      btn.id = `boppo-btn-${i}`;
      btn.className = `relative w-full aspect-square rounded-2xl flex items-center justify-center transition-all duration-200 overflow-hidden brightness-90 opacity-40 bg-white/[0.02] border border-white/5`;
      btn.onclick = () => this.handleButtonPress(i);
      this.elements.gameGrid.appendChild(btn);
    }
  }

  private setupEventListeners() {
    document.getElementById('start-avoid')!.onclick = () => this.startGame('avoid');
    document.getElementById('start-target')!.onclick = () => this.startGame('target');
    document.getElementById('pause-btn')!.onclick = () => this.togglePause();
    document.getElementById('resume-btn')!.onclick = () => this.togglePause();
    document.getElementById('home-btn')!.onclick = () => this.goHome();
    document.getElementById('pause-home-btn')!.onclick = () => this.goHome();
    document.getElementById('gameover-home-btn')!.onclick = () => this.goHome();
    document.getElementById('restart-btn')!.onclick = () => this.startGame(this.state.mode);
    
    this.elements.layoutToggle.onclick = () => this.toggleLayout();

    // Set initial icons for static buttons
    this.elements.pauseBtn.innerHTML = this.getIcon('Pause', 16);
    this.elements.homeBtn.innerHTML = this.getIcon('Home', 16);
    this.elements.layoutToggle.innerHTML = this.getIcon('RefreshCw', 16);
    
    document.getElementById('start-avoid')!.innerHTML = `${this.getIcon('AlertTriangle', 16, 'text-red-600 mr-4')} Avoid Mode`;
    document.getElementById('start-target')!.innerHTML = `${this.getIcon('Target', 16, 'mr-4')} Target Mode`;
    
    document.getElementById('resume-btn')!.innerHTML = `${this.getIcon('Play', 16, 'mr-4')} Resume Link`;
    document.getElementById('pause-home-btn')!.innerHTML = `${this.getIcon('Home', 16, 'mr-4')} Return Home`;
    document.getElementById('restart-btn')!.innerHTML = `${this.getIcon('RefreshCw', 16, 'mr-4')} Re-Initialize Link`;
    document.getElementById('gameover-home-btn')!.innerHTML = `${this.getIcon('Home', 16, 'mr-4')} Return Home`;
  }

  private toggleLayout() {
    this.state.isLandscapeForced = !this.state.isLandscapeForced;
    localStorage.setItem('boppo-force-landscape', this.state.isLandscapeForced.toString());
    this.applyForcedLayout();
    this.triggerHaptic('light');
    this.soundManager.play('tap');
    this.updateUI();
  }

  private applyForcedLayout() {
    if (this.state.isLandscapeForced) {
      this.elements.appRoot.classList.add('force-landscape');
    } else {
      this.elements.appRoot.classList.remove('force-landscape');
    }
  }

  private triggerHaptic(type: 'light' | 'heavy' = 'light') {
    if ('vibrate' in navigator) {
      navigator.vibrate(type === 'heavy' ? [80, 40, 80] : 30);
    }
  }

  private startGame(mode: GameMode) {
    this.soundManager.play('start');
    this.state.status = 'loading';
    this.state.mode = mode;
    this.state.score = 0;
    this.state.difficulty = 1;
    this.state.buttonColors = Array(10).fill(null);
    this.clearAllTimers();
    this.updateUI();

    let percent = 0;
    const interval = setInterval(() => {
      percent += Math.floor(Math.random() * 15) + 5;
      if (percent >= 100) {
        percent = 100;
        clearInterval(interval);
        setTimeout(() => this.beginPlaying(), 500);
      }
      this.elements.loadingPercent.textContent = `${percent}%`;
      this.elements.loadingBar.style.width = `${percent}%`;
    }, 100);
  }

  private beginPlaying() {
    this.state.status = 'playing';
    this.state.dangerColor = GAME_COLORS[Math.floor(Math.random() * GAME_COLORS.length)];
    this.updateUI();
    this.startSpawning();
  }

  private startSpawning() {
    const interval = Math.max(250, 900 - (this.state.difficulty * 70));
    this.spawnInterval = window.setInterval(() => this.spawnColor(), interval);
  }

  private spawnColor() {
    if (this.state.status !== 'playing') return;

    const availableIndices = this.state.buttonColors
      .map((c, i) => (c === null ? i : null))
      .filter(i => i !== null) as number[];

    if (availableIndices.length === 0) return;

    const randomIndex = availableIndices[Math.floor(Math.random() * availableIndices.length)];
    const randomColor = GAME_COLORS[Math.floor(Math.random() * GAME_COLORS.length)];
    
    this.state.buttonColors[randomIndex] = randomColor;
    this.updateButtonUI(randomIndex);

    const duration = Math.max(500, 1800 - (this.state.difficulty * 130));
    this.buttonTimeouts[randomIndex] = window.setTimeout(() => {
      this.state.buttonColors[randomIndex] = null;
      this.updateButtonUI(randomIndex);
      this.buttonTimeouts[randomIndex] = null;
    }, duration);
  }

  private handleButtonPress(index: number) {
    if (this.state.status !== 'playing') {
      this.triggerHaptic('light');
      this.soundManager.play('tap');
      return;
    }

    const pressedColor = this.state.buttonColors[index];
    if (pressedColor === null) {
      this.triggerHaptic('light');
      this.soundManager.play('tap');
      return;
    }

    if (this.buttonTimeouts[index]) {
      clearTimeout(this.buttonTimeouts[index]!);
      this.buttonTimeouts[index] = null;
    }

    const isCorrect = this.state.mode === 'avoid' 
      ? pressedColor !== this.state.dangerColor
      : pressedColor === this.state.dangerColor;

    if (!isCorrect) {
      this.gameOver();
    } else {
      this.triggerHaptic('light');
      this.soundManager.play('success');
      this.state.score++;
      this.state.difficulty = Math.min(10, 1 + Math.floor(this.state.score / 7));
      this.state.buttonColors[index] = null;
      this.updateButtonUI(index);
      this.updateUI();
      
      // Restart spawning with new difficulty if needed
      if (this.spawnInterval) {
        clearInterval(this.spawnInterval);
        this.startSpawning();
      }
    }
  }

  private gameOver() {
    this.triggerHaptic('heavy');
    this.soundManager.play('fail');
    this.state.status = 'gameOver';
    this.state.highScore = Math.max(this.state.highScore, this.state.score);
    localStorage.setItem('boppo-high-score', this.state.highScore.toString());
    this.clearAllTimers();
    this.updateUI();
  }

  private togglePause() {
    if (this.state.status === 'playing') {
      this.state.status = 'paused';
      this.clearAllTimers();
    } else if (this.state.status === 'paused') {
      this.state.status = 'playing';
      this.startSpawning();
    }
    this.soundManager.play('tap');
    this.triggerHaptic('light');
    this.updateUI();
  }

  private goHome() {
    this.state.status = 'idle';
    this.state.score = 0;
    this.state.buttonColors = Array(10).fill(null);
    this.clearAllTimers();
    this.soundManager.play('tap');
    this.triggerHaptic('light');
    this.updateUI();
  }

  private clearAllTimers() {
    if (this.spawnInterval) clearInterval(this.spawnInterval);
    this.spawnInterval = null;
    this.buttonTimeouts.forEach((t, i) => {
      if (t) clearTimeout(t);
      this.buttonTimeouts[i] = null;
    });
  }

  private updateButtonUI(index: number) {
    const btn = document.getElementById(`boppo-btn-${index}`)!;
    const color = this.state.buttonColors[index];
    if (color) {
      btn.style.backgroundColor = color;
      btn.style.boxShadow = `0 0 30px ${color}44, inset 0 0 15px rgba(255,255,255,0.2)`;
      btn.style.border = `1px solid rgba(255,255,255,0.5)`;
      btn.classList.remove('brightness-90', 'opacity-40');
      btn.classList.add('brightness-110');
      btn.innerHTML = `
        <div class="absolute inset-0 w-full h-[2px] bg-white/20 blur-[1px] z-0 animate-scan"></div>
        <div class="w-1.5 h-1.5 bg-white rounded-full shadow-[0_0_12px_white] relative z-10"></div>
      `;
    } else {
      btn.style.backgroundColor = 'rgba(255,255,255,0.02)';
      btn.style.boxShadow = `inset 0 1px 2px rgba(255,255,255,0.02)`;
      btn.style.border = `1px solid rgba(255,255,255,0.05)`;
      btn.classList.add('brightness-90', 'opacity-40');
      btn.classList.remove('brightness-110');
      btn.innerHTML = '';
    }
  }

  private updateUI() {
    this.elements.highScore.textContent = this.state.highScore.toString().padStart(3, '0');
    this.elements.currentScore.textContent = this.state.score.toString().padStart(3, '0');
    
    // Visibility toggles
    this.elements.pauseBtn.classList.toggle('hidden', this.state.status !== 'playing');
    this.elements.homeBtn.classList.toggle('hidden', 
      this.state.status === 'idle' || this.state.status === 'loading'
    );
    this.elements.idleActions.classList.toggle('hidden', this.state.status !== 'idle');
    this.elements.loadingOverlay.classList.toggle('hidden', this.state.status !== 'loading');
    this.elements.pauseOverlay.classList.toggle('hidden', this.state.status !== 'paused');
    this.elements.gameoverOverlay.classList.toggle('hidden', this.state.status !== 'gameOver');
    this.elements.intensityContainer.classList.toggle('hidden', this.state.status !== 'playing');

    if (this.state.status === 'playing') {
      this.elements.modeIndicator.innerHTML = `
        <div class="bg-white/[0.02] rounded-3xl p-5 flex items-center justify-between border border-white/5 backdrop-blur-md shadow-2xl">
          <div class="flex items-center gap-4">
            <div class="relative">
              <div class="w-3 h-3 rounded-full ${this.state.mode === 'avoid' ? 'bg-red-500' : 'bg-emerald-500'} animate-ping absolute inset-0 opacity-40"></div>
              <div class="w-3 h-3 rounded-full ${this.state.mode === 'avoid' ? 'bg-red-500 shadow-[0_0_12px_rgba(239,68,68,0.8)]' : 'bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.8)]'} relative z-10"></div>
            </div>
            <div class="flex flex-col">
              <span class="text-[10px] uppercase font-bold tracking-[0.2em] text-white">
                ${this.state.mode === 'avoid' ? 'Threat Signature' : 'Target Frequency'}
              </span>
              <span class="text-[8px] uppercase font-medium text-slate-500 tracking-widest">
                ${this.state.mode === 'avoid' ? 'Avoid matching frequency' : 'Synchronize with frequency'}
              </span>
            </div>
          </div>
          <div class="w-20 h-10 rounded-2xl border border-white/10 shadow-inner flex items-center justify-center transition-colors duration-500" style="background-color: ${this.state.dangerColor}">
            ${this.getIcon(this.state.mode === 'avoid' ? 'AlertTriangle' : 'Target', 16, 'text-white/30')}
          </div>
        </div>
      `;
      
      this.elements.intensityLabel.textContent = `Intensity Level 0${this.state.difficulty}`;
      this.elements.intensityBars.innerHTML = Array.from({ length: 10 }).map((_, i) => `
        <div class="flex-1 h-1.5 rounded-full transition-all duration-700 ${i < this.state.difficulty ? 'bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.5)]' : 'bg-white/5'}"></div>
      `).join('');
    } else if (this.state.status === 'idle') {
      this.elements.modeIndicator.innerHTML = `
        <div class="h-[82px] flex flex-col items-center justify-center border border-dashed border-white/10 rounded-3xl bg-white/[0.01]">
          ${this.getIcon('Loader2', 20, 'text-slate-700 animate-spin mb-2')}
          <p class="text-[9px] uppercase font-bold tracking-[0.3em] text-slate-600">Awaiting Sequence Command</p>
        </div>
      `;
    } else if (this.state.status === 'gameOver') {
      this.elements.finalScore.textContent = this.state.score.toString();
      this.elements.gameoverReason.textContent = this.state.mode === 'avoid' 
        ? 'Critical failure: Neural desync detected' 
        : 'Target lost: Frequency synchronization failed';
    }

    // Update buttons
    for (let i = 0; i < 10; i++) {
      this.updateButtonUI(i);
    }
  }
}

// Initialize
window.addEventListener('DOMContentLoaded', () => {
  new BoppoGame();
});
