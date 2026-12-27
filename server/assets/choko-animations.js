// ═══════════════════════════════════════════════════════════════════════════
// choko-animations.js — Expressive living animations & reactive particle
// bursts for Choko inside Maxwell (zero edits to server.js).
//
// Reacts live to:
//   - Organic breathing / squash-and-stretch idle sway
//   - Pet / click happy bounce + floating heart/star burst
//   - Terminal command pass (celebration wiggle + golden sparkles)
//   - Terminal command fail (curious head-tilt + alert pulse)
// ═══════════════════════════════════════════════════════════════════════════

(function initChokoAnimations() {
    if (window.__CHOKO_ANIM_ENHANCED) return;
    window.__CHOKO_ANIM_ENHANCED = true;

    const style = document.createElement('style');
    style.textContent = `
        @keyframes choko-alive-breathe {
            0%, 100% { transform: translateY(0px) scale(1, 1) rotate(0deg); }
            25%      { transform: translateY(-4px) scale(1.02, 0.98) rotate(-1.5deg); }
            50%      { transform: translateY(-7px) scale(0.99, 1.03) rotate(0.5deg); }
            75%      { transform: translateY(-3px) scale(1.01, 0.99) rotate(1.8deg); }
        }
        @keyframes choko-happy-hop {
            0%   { transform: translateY(0) scale(1, 1) rotate(0deg); }
            20%  { transform: translateY(3px) scale(1.12, 0.88) rotate(-4deg); }
            45%  { transform: translateY(-16px) scale(0.94, 1.1) rotate(6deg); }
            70%  { transform: translateY(-4px) scale(1.05, 0.96) rotate(-3deg); }
            100% { transform: translateY(0) scale(1, 1) rotate(0deg); }
        }
        @keyframes choko-victory-wiggle {
            0%   { transform: scale(1) rotate(0deg); }
            18%  { transform: scale(1.14) rotate(-12deg) translateY(-8px); }
            36%  { transform: scale(1.16) rotate(12deg) translateY(-12px); }
            54%  { transform: scale(1.12) rotate(-9deg) translateY(-7px); }
            72%  { transform: scale(1.08) rotate(7deg) translateY(-3px); }
            100% { transform: scale(1) rotate(0deg) translateY(0); }
        }
        @keyframes choko-curious-tilt {
            0%   { transform: rotate(0deg) scale(1); }
            30%  { transform: rotate(-14deg) translateY(-3px) scale(1.06); }
            70%  { transform: rotate(10deg) translateY(-2px) scale(1.04); }
            100% { transform: rotate(0deg) scale(1); }
        }
        @keyframes choko-particle-pop {
            0%   { opacity: 0; transform: translate(0, 0) scale(0.4) rotate(0deg); }
            20%  { opacity: 1; transform: translate(var(--dx1), var(--dy1)) scale(1.15) rotate(var(--rot)); }
            100% { opacity: 0; transform: translate(var(--dx2), var(--dy2)) scale(0.75) rotate(calc(var(--rot) * 1.8)); }
        }
        .choko-avatar {
            animation: choko-alive-breathe 3.8s ease-in-out infinite !important;
            will-change: transform;
        }
        .choko-avatar.choko-anim-hop {
            animation: choko-happy-hop 0.65s cubic-bezier(.34,1.56,.64,1) !important;
        }
        .choko-avatar.choko-anim-victory {
            animation: choko-victory-wiggle 0.85s cubic-bezier(.34,1.56,.64,1) !important;
            filter: drop-shadow(0 0 14px rgba(52, 211, 153, 0.7));
        }
        .choko-avatar.choko-anim-curious {
            animation: choko-curious-tilt 0.75s ease-in-out !important;
            filter: drop-shadow(0 0 12px rgba(251, 191, 36, 0.65));
        }
        .choko-burst-particle {
            position: fixed;
            pointer-events: none;
            z-index: 10020;
            font-size: 14px;
            animation: choko-particle-pop 0.95s ease-out forwards;
            user-select: none;
        }
    `;
    document.head.appendChild(style);

    function spawnParticles(anchorEl, emojis = ['✨', '💖', '⭐', '🐾']) {
        if (!anchorEl) return;
        const rect = anchorEl.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const count = 6;
        for (let i = 0; i < count; i++) {
            const p = document.createElement('span');
            p.className = 'choko-burst-particle';
            p.textContent = emojis[i % emojis.length];
            const angle = (Math.PI * 2 * i) / count + (Math.random() * 0.5 - 0.25);
            const r1 = 22 + Math.random() * 14;
            const r2 = 48 + Math.random() * 24;
            p.style.left = `${cx}px`;
            p.style.top = `${cy}px`;
            p.style.setProperty('--dx1', `${Math.cos(angle) * r1}px`);
            p.style.setProperty('--dy1', `${Math.sin(angle) * r1 - 10}px`);
            p.style.setProperty('--dx2', `${Math.cos(angle) * r2}px`);
            p.style.setProperty('--dy2', `${Math.sin(angle) * r2 - 28}px`);
            p.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 40)}deg`);
            document.body.appendChild(p);
            setTimeout(() => p.remove(), 1000);
        }
    }

    function triggerChokoMood(moodClass, emojis) {
        const avatars = document.querySelectorAll('.choko-avatar');
        avatars.forEach(el => {
            el.classList.remove('choko-anim-hop', 'choko-anim-victory', 'choko-anim-curious');
            void el.offsetWidth; // restart CSS keyframe cleanly
            el.classList.add(moodClass);
            spawnParticles(el, emojis);
            setTimeout(() => el.classList.remove(moodClass), 950);
        });
    }

    // Pet / click reaction on any Choko avatar
    document.addEventListener('click', (e) => {
        const avatar = e.target?.closest?.('.choko-avatar');
        if (avatar) {
            triggerChokoMood('choko-anim-hop', ['💖', '✨', '🐾', '⭐']);
        }
    }, true);

    // Live terminal command pass/fail reactions
    window.addEventListener('max:command-result', (e) => {
        const ok = Boolean(e?.detail?.ok);
        if (ok) {
            triggerChokoMood('choko-anim-victory', ['🎉', '✨', '⭐', '💚']);
        } else {
            triggerChokoMood('choko-anim-curious', ['🔍', '⚡', '❓']);
        }
    });
})();
