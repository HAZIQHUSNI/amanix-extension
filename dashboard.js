/* ============================================
   AMANIX - DASHBOARD SCRIPT (CSP-SAFE)
   Reads session from chrome.storage.local
   ============================================ */

const SESSION_KEY = 'amanix_session';
const USERDATA_PREFIX = 'amanix_userdata_';

const BADGES = [
  { name: 'Privacy Novice', points: 50, emoji: '🟢' },
  { name: 'Location Guard', points: 200, emoji: '📍' },
  { name: 'Phone Guardian', points: 400, emoji: '📱' },
  { name: 'Smart Sharer', points: 750, emoji: '🌟' }
];

const REWARDS = [
  { id: 'coffee', name: 'Free Campus Coffee', cost: 150, emoji: '☕', desc: 'Redeem for 1 free regular coffee or tea at participating campus cafes.' },
  { id: 'boba', name: 'Boba Drink Voucher', cost: 300, emoji: '🧋', desc: 'Enjoy RM5 off any boba milk tea from partnering merchant outlets.' },
  { id: 'snack', name: 'Snack Combo Set', cost: 450, emoji: '🥨', desc: 'Get a free pastry or snack combo set with any meal purchase.' }
];

let currentSession = null;
let currentUserData = null;

// ===== Initialize =====
window.addEventListener('DOMContentLoaded', async () => {
  const logoutBtn = document.getElementById('logoutBtn');
  if (logoutBtn) logoutBtn.addEventListener('click', logout);

  // CSP-safe: event delegation for Redeem / Download buttons (inline onclick is blocked in MV3)
  document.getElementById('rewardsGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('.redeem-btn');
    if (!btn || btn.disabled) return;

    if (btn.dataset.action === 'download') {
      downloadVoucher(btn.dataset.rewardName, btn.dataset.voucherCode, currentSession?.name || currentSession?.username || 'Student');
    } else {
      window.redeemReward(btn.dataset.rewardId, Number(btn.dataset.cost));
    }
  });

  const settingsLink = document.getElementById('settingsLink');
  const helpLink = document.getElementById('helpLink');
  if (settingsLink) settingsLink.addEventListener('click', (e) => { e.preventDefault(); alert('Settings coming soon.'); });
  if (helpLink) helpLink.addEventListener('click', (e) => { e.preventDefault(); alert('Help & FAQ coming soon.'); });

  await loadEverything();
  setInterval(loadEverything, 10000);
});

// ===== Load session + user data =====
async function loadEverything() {
  try {
    const sessionResult = await chrome.storage.local.get([SESSION_KEY]);
    currentSession = sessionResult[SESSION_KEY];

    if (!currentSession) {
      console.log('⚠️ No session — redirecting to login');
      window.location.href = 'login.html';
      return;
    }

    const userKey = USERDATA_PREFIX + currentSession.userId;
    const dataResult = await chrome.storage.local.get([userKey]);
    currentUserData = dataResult[userKey] || createDefaultUserData();

    renderHeader();
    renderStats();
    renderBadges();
    renderRewards();
    renderActivity();
    renderPerformance();
    renderProfile();

  } catch (error) {
    console.error('❌ Dashboard load error:', error);
  }
}

// ===== Default data =====
function createDefaultUserData() {
  return {
    userId: currentSession.userId,
    points: 0,
    streak: 0,
    badges: [],
    redeemedRewards: [],
    vouchers: {},
    totalMasks: 0,
    postsProtected: 0,
    riskyCaught: 0,
    activityLog: [],
    lastActiveDate: null
  };
}

// ===== Render header =====
function renderHeader() {
  const displayName = currentSession.name || currentSession.username || 'User';
  const firstName = displayName.split(' ')[0];
  document.getElementById('welcomeText').textContent = `Welcome back, ${firstName}! 👋`;

  const message = currentUserData.postsProtected > 0
    ? `You have protected ${currentUserData.postsProtected} posts — great work!`
    : 'Ready to protect your privacy today?';
  document.getElementById('welcomeSub').textContent = message;

  document.getElementById('streakPill').textContent = `🔥 ${currentUserData.streak || 0} day streak`;
}

// ===== Render stat cards =====
function renderStats() {
  const points = currentUserData.points || 0;
  document.getElementById('totalPoints').textContent = points;

  const weekAgo = Date.now() - (7 * 24 * 60 * 60 * 1000);
  const weekPoints = (currentUserData.activityLog || [])
    .filter(a => new Date(a.timestamp).getTime() > weekAgo)
    .reduce((sum, a) => sum + (a.points || 0), 0);
  document.getElementById('pointsSub').textContent = `${weekPoints >= 0 ? '+' : ''}${weekPoints} pts this week`;

  document.getElementById('streakValue').textContent = currentUserData.streak || 0;
  document.getElementById('streakSub').textContent = currentUserData.streak > 1 ? 'Personal best!' : 'Keep it up!';

  document.getElementById('postsProtected').textContent = currentUserData.postsProtected || 0;

  const earned = (currentUserData.badges || []).length;
  document.getElementById('badgesCount').textContent = `${earned} / 4`;
  document.getElementById('badgesSub').textContent = earned < 4 ? `${4 - earned} more to unlock` : 'All unlocked! 🎉';
}

// ===== Render badge grid =====
function renderBadges() {
  const grid = document.getElementById('badgeGrid');
  const earnedBadges = currentUserData.badges || [];

  grid.innerHTML = BADGES.map(badge => {
    const isEarned = earnedBadges.includes(badge.name);
    return `
      <div class="badge-card ${isEarned ? 'earned' : 'locked'}">
        <div class="badge-emoji">${badge.emoji}</div>
        <div class="badge-name">${badge.name}</div>
        <div class="badge-points">${badge.points} pts</div>
        <div class="badge-status ${isEarned ? 'earned' : 'locked'}">
          ${isEarned ? '✅ Earned' : '🔒 Locked'}
        </div>
      </div>
    `;
  }).join('');

  const nextBadge = BADGES.find(b => !earnedBadges.includes(b.name));
  if (nextBadge) {
    const points = currentUserData.points || 0;
    const progress = Math.min(100, (points / nextBadge.points) * 100);
    document.getElementById('nextBadgeLabel').textContent = `Next: ${nextBadge.name}`;
    document.getElementById('nextBadgePoints').textContent = `${points} / ${nextBadge.points}`;
    document.getElementById('nextBadgeBar').style.width = progress + '%';
  } else {
    document.getElementById('nextBadgeLabel').textContent = '🎉 All badges unlocked!';
    document.getElementById('nextBadgePoints').textContent = `${currentUserData.points} pts`;
    document.getElementById('nextBadgeBar').style.width = '100%';
  }
}

// ===== Render Rewards Store =====
function renderRewards() {
  const grid = document.getElementById('rewardsGrid');
  const userPoints = currentUserData.points || 0;
  const redeemed = currentUserData.redeemedRewards || [];
  const savedVouchers = currentUserData.vouchers || {};

  grid.innerHTML = REWARDS.map(reward => {
    const canAfford = userPoints >= reward.cost;
    const isRedeemed = redeemed.includes(reward.id);
    const existingCode = savedVouchers[reward.id] || '';

    let btnText = 'Redeem';
    let btnDisabled = '';
    let actionType = 'redeem';

    if (isRedeemed) {
      btnText = '⬇️ Download Voucher';
      actionType = 'download';
    } else if (!canAfford) {
      btnText = 'Need more pts';
      btnDisabled = 'disabled';
    }

    return `
      <div class="reward-card">
        <div>
          <div class="reward-top">
            <div class="reward-emoji">${reward.emoji}</div>
            <div>
              <div class="reward-title">${reward.name}</div>
              <div class="reward-desc">${reward.desc}</div>
            </div>
          </div>
        </div>
        <div class="reward-footer">
          <div class="reward-cost">🪙 ${reward.cost} pts</div>
          <button class="redeem-btn" ${btnDisabled}
            data-action="${actionType}"
            data-reward-id="${reward.id}"
            data-reward-name="${reward.name}"
            data-voucher-code="${existingCode}"
            data-cost="${reward.cost}">${btnText}</button>
        </div>
      </div>
    `;
  }).join('');
}

// ===== Generate & Download Voucher Image (.png) =====
function downloadVoucher(rewardName, voucherCode, userName) {
  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 300;
  const ctx = canvas.getContext('2d');

  // Background
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Dashed border
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 4;
  ctx.setLineDash([12, 8]);
  ctx.strokeRect(16, 16, canvas.width - 32, canvas.height - 32);
  ctx.setLineDash([]);

  // Header
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('🛡️ AMANIX PRIVACY REWARD VOUCHER', 40, 62);

  // Reward Name
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(rewardName, 40, 115);

  // Voucher Code Box
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(40, 140, 520, 65);
  ctx.fillStyle = '#4ade80';
  ctx.font = 'bold 30px monospace';
  ctx.fillText(`CODE: ${voucherCode}`, 60, 182);

  // Footer details
  ctx.fillStyle = '#94a3b8';
  ctx.font = '15px sans-serif';
  ctx.fillText(`Issued to: ${userName}  |  Date: ${new Date().toLocaleDateString()}`, 40, 248);

  // Trigger download
  const link = document.createElement('a');
  link.download = `${voucherCode}.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// ===== Redeem Reward Logic =====
// Re-read the latest saved data (the extension may have added points since the last refresh)
async function refreshCurrentUserData() {
  const userKey = USERDATA_PREFIX + currentSession.userId;
  const res = await chrome.storage.local.get([userKey]);
  if (res[userKey]) currentUserData = res[userKey];
}

window.redeemReward = async function(rewardId, cost) {
  await refreshCurrentUserData();
  if ((currentUserData.points || 0) < cost) {
    alert('Not enough points to redeem this reward yet!');
    return;
  }

  const rewardObj = REWARDS.find(r => r.id === rewardId);
  const rewardName = rewardObj ? rewardObj.name : rewardId;

  if (confirm(`Spend ${cost} points to redeem "${rewardName}"? You will have ${currentUserData.points - cost} pts left.`)) {
    await refreshCurrentUserData();
    if ((currentUserData.points || 0) < cost) {
      alert('Not enough points to redeem this reward yet!');
      return;
    }

    const voucherCode = 'AMANIX-' + Math.floor(1000 + Math.random() * 9000);

    currentUserData.points -= cost;
    if (!currentUserData.redeemedRewards) currentUserData.redeemedRewards = [];
    currentUserData.redeemedRewards.push(rewardId);

    if (!currentUserData.vouchers) currentUserData.vouchers = {};
    currentUserData.vouchers[rewardId] = voucherCode;

    // Log the redemption in activity
    if (!currentUserData.activityLog) currentUserData.activityLog = [];
    currentUserData.activityLog.unshift({
      action: `Redeemed reward: ${rewardName} (${voucherCode})`,
      points: -cost,
      timestamp: new Date().toISOString(),
      risk: 'REWARD'
    });

    // Save to storage
    const userKey = USERDATA_PREFIX + currentSession.userId;
    await chrome.storage.local.set({ [userKey]: currentUserData });

    // Download voucher PNG immediately
    downloadVoucher(rewardName, voucherCode, currentSession.name || currentSession.username || 'Student');

    alert(`🎉 Successfully redeemed! Your voucher (${voucherCode}) has been downloaded.`);
    loadEverything();
  }
};

// ===== Render activity log =====
function renderActivity() {
  const list = document.getElementById('activityList');
  const log = (currentUserData.activityLog || []).slice(0, 10);

  if (log.length === 0) {
    list.innerHTML = `
      <div class="activity-item">
        <div class="activity-left">
          <span class="activity-icon">⏳</span>
          <div>
            <div class="activity-text">No activity yet</div>
            <div class="activity-meta">Start masking posts to see your progress</div>
          </div>
        </div>
      </div>
    `;
    return;
  }

  list.innerHTML = log.map(item => {
    const time = formatTime(item.timestamp);
    const riskLabel = item.risk && item.risk !== 'REWARD' ? ` · ${item.risk} risk` : '';
    const pointsClass = item.points > 0 ? '' : 'zero';
    const pointsText = item.points > 0 ? `+${item.points} pts` : `${item.points} pts`;

    let icon = '📝';
    if (item.action && item.action.includes('Masked')) icon = '🛡️';
    else if (item.action && item.action.includes('Edited')) icon = '✏️';
    else if (item.action && item.action.includes('Redeemed')) icon = '🎁';

    return `
      <div class="activity-item">
        <div class="activity-left">
          <span class="activity-icon">${icon}</span>
          <div>
            <div class="activity-text">${item.action || 'Activity'}</div>
            <div class="activity-meta">${time}${riskLabel}</div>
          </div>
        </div>
        <div class="activity-points ${pointsClass}">${pointsText}</div>
      </div>
    `;
  }).join('');
}

// ===== Format time =====
function formatTime(isoString) {
  if (!isoString) return '';
  const then = new Date(isoString).getTime();
  const diff = Date.now() - then;

  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  if (hours < 24) return `${hours} hours ago`;
  if (days < 7) return `${days} days ago`;
  return new Date(isoString).toLocaleDateString();
}

// ===== Render performance =====
function renderPerformance() {
  const risky = currentUserData.riskyCaught || 0;
  const masks = currentUserData.totalMasks || 0;
  const protectedPosts = currentUserData.postsProtected || 0;

  const editRate = risky > 0 ? Math.round((protectedPosts / risky) * 100) : 0;
  document.getElementById('editRate').textContent = editRate + '%';

  const maskingRate = risky > 0 ? Math.round((masks / risky) * 100) : 0;
  document.getElementById('maskingRate').textContent = maskingRate + '%';

  document.getElementById('responseTime').textContent = '156 ms';
}

// ===== Render profile footer =====
function renderProfile() {
  const name = currentSession.name || currentSession.username;
  const initials = name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);

  document.getElementById('profileAvatar').textContent = initials;
  document.getElementById('profileName').textContent = name;

  const points = currentUserData.points || 0;
  let level = 1;
  let levelTitle = 'Beginner';
  if (points >= 750) { level = 5; levelTitle = 'Smart Sharer'; }
  else if (points >= 400) { level = 4; levelTitle = 'Phone Guardian'; }
  else if (points >= 200) { level = 3; levelTitle = 'Location Guard'; }
  else if (points >= 50) { level = 2; levelTitle = 'Privacy Novice'; }

  document.getElementById('profileLevel').textContent = `Level ${level} · ${levelTitle}`;
}

// ===== Logout =====
async function logout() {
  if (!confirm('Are you sure you want to log out?')) return;
  await chrome.storage.local.remove([SESSION_KEY]);
  window.location.href = 'login.html';
}

console.log('🛡️ Amanix Dashboard loaded');