// SNU Golf Application v2.5
// Supabase Configuration
const SUPABASE_URL = 'https://qfzmwlyqezmkkxtpscik.supabase.co';
const SUPABASE_KEY = 'sb_publishable_mYejtROOg-2JN7z6_RlWdg_PXYSYgFi'; // Anon Key
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Rendering Guards to prevent duplication
let isRenderingAdminMembers = false;
let isRenderingAdminData = false;

// Force cleanup of legacy local login state to ensure sessionStorage takes over
if (localStorage.getItem('snu_golf_logged_in')) {
    const wasLoggedIn = localStorage.getItem('snu_golf_logged_in');
    if (wasLoggedIn === 'true') {
        sessionStorage.setItem('snu_golf_logged_in', 'true');
    }
    localStorage.removeItem('snu_golf_logged_in');
}

// Global Score Data Storage (Original 2D Array format for compatibility)
let G_SCORES_RAW = [];
let CURRENT_RSVP_YEAR = '2027';
let CURRENT_SPONSOR_YEAR = '2026';
let CURRENT_AWARD_YEAR = '2026';
let CURRENT_ADMIN_RSVP_YEAR = '2027';
let G_CACHED_RSVPS = null;

/**
 * Supabase에서 스코어 데이터를 불러와 기존 CSV 호환 형식(2D Array)으로 변환합니다.
 */
async function loadScoresFromSupabase() {
    try {
        const [{ data: scores, error }, { data: members, error: memberError }] = await Promise.all([
            supabaseClient.from('scores').select('*').order('round_count', { ascending: true }),
            supabaseClient.from('members').select('name')
        ]);

        if (error || memberError) throw error || memberError;

        // 1. 헤더 생성 (이름순 정렬)
        const sortedMemberNames = members.map(m => m.name.trim()).sort((a, b) => a.localeCompare(b, 'ko'));
        const header = ['', '', 'Name', ...sortedMemberNames];

        // 2. 데이터 행 변환 및 핸디캡 행 분리
        let handicapRow = ['count', 'Date', 'CC/HD', ...sortedMemberNames.map(() => '0')];
        const dataRows = [];

        scores.forEach(s => {
            const row = [s.round_count.toString(), s.date || '', s.venue || ''];
            const scoresMap = s.scores_data || {};
            sortedMemberNames.forEach(name => {
                row.push(scoresMap[name] || '');
            });

            if (s.round_count === 0) {
                handicapRow = row;
            } else {
                dataRows.push(row);
            }
        });

        G_SCORES_RAW = [header, handicapRow, ...dataRows];
        console.log("Supabase Scores Loaded:", G_SCORES_RAW.length, "rows (including Handicap)");
        return G_SCORES_RAW;
    } catch (err) {
        console.error("Failed to load scores from Supabase:", err);
        return [];
    }
}

document.addEventListener('DOMContentLoaded', () => {
    // Smooth scrolling for navigation links
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', function (e) {
            e.preventDefault();
            document.querySelector(this.getAttribute('href')).scrollIntoView({
                behavior: 'smooth'
            });
        });
    });

    // Intersection Observer for scroll animations
    const observerOptions = {
        root: null,
        rootMargin: '0px',
        threshold: 0.1
    };

    const observer = new IntersectionObserver((entries, observer) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('visible');
                observer.unobserve(entry.target); // Animate only once
            }
        });
    }, observerOptions);

    const fadeElements = document.querySelectorAll('.fade-in-on-scroll');
    fadeElements.forEach(el => {
        observer.observe(el);
    });

    // Render Scores using global data
    const scoreContainer = document.getElementById('score-table-container');
    if (scoreContainer) {
        loadScoresFromSupabase().then(data => {
            renderTable(data, scoreContainer, false);
        });
    }

    // Login Check & Section Toggle
    checkLogin();

    // RSVP Logic
    initRSVP();

    // Global UI components & Data Loading
    loadMembers();
    renderPublicRSVPs();
    initAdminTabs();
    initAdminMemberManagement();
    initAdminButtons();

    // Admin Modal setup (legacy logic removed - handled by login.html redirect)

    // PWA Install Prompt
    initPWAInstall();
});

let deferredPrompt;
function initPWAInstall() {
    const installBtn = document.getElementById('pwa-install-btn');
    if (!installBtn) return;

    window.addEventListener('beforeinstallprompt', (e) => {
        // Prevent Chrome 67 and earlier from automatically showing the prompt
        e.preventDefault();
        // Stash the event so it can be triggered later.
        deferredPrompt = e;
        // Update UI notify the user they can install the PWA
        installBtn.classList.remove('hidden');
    });

    installBtn.addEventListener('click', (e) => {
        // hide our user interface that shows our A2HS button
        installBtn.classList.add('hidden');
        // Show the prompt
        deferredPrompt.prompt();
        // Wait for the user to respond to the prompt
        deferredPrompt.userChoice.then((choiceResult) => {
            if (choiceResult.outcome === 'accepted') {
                console.log('User accepted the A2HS prompt');
            } else {
                console.log('User dismissed the A2HS prompt');
            }
            deferredPrompt = null;
        });
    });

    window.addEventListener('appinstalled', (evt) => {
        console.log('a2hs', 'installed');
        installBtn.classList.add('hidden');
    });
}

function checkLogin() {
    const isLoggedIn = sessionStorage.getItem('snu_golf_logged_in') === 'true';
    const protectedSections = document.querySelectorAll('.protected-section');
    const loginLink = document.getElementById('login-link');

    if (isLoggedIn) {
        protectedSections.forEach(el => el.classList.remove('hidden'));
        if (loginLink) {
            loginLink.textContent = '로그아웃';
            loginLink.href = '#';
            loginLink.onclick = async (e) => {
                e.preventDefault();
                sessionStorage.removeItem('snu_golf_logged_in');
                sessionStorage.removeItem('snu_golf_admin_logged_in');
                sessionStorage.removeItem('userRole');
                try { await supabaseClient.auth.signOut(); } catch (err) { console.warn(err); }
                window.location.reload();
            };
        }
    } else {
        protectedSections.forEach(el => el.classList.add('hidden'));
        if (loginLink) {
            loginLink.textContent = '로그인';
            loginLink.href = 'login.html';
            loginLink.onclick = null;
        }
    }

    // Hero Buttons Logic for Public/Protected
    const galleryLink = document.getElementById('gallery-link');
    if (galleryLink) {
        galleryLink.onclick = (e) => {
            if (!isLoggedIn) {
                e.preventDefault();
                if (confirm('회원 전용 메뉴입니다. 로그인 하시겠습니까?')) {
                    window.location.href = 'login.html?next=gallery.html';
                }
            }
        };
    }

    const heroRsvpBtn = document.getElementById('hero-rsvp-btn');
    const heroScoresBtn = document.getElementById('hero-scores-btn');

    if (heroScoresBtn) {
        heroScoresBtn.onclick = (e) => {
            if (!isLoggedIn) {
                e.preventDefault();
                if (confirm('회원 전용 메뉴입니다. 로그인 하시겠습니까?')) {
                    window.location.href = 'login.html?next=index.html#scores';
                }
            }
        };
    }

    if (heroRsvpBtn) {
        heroRsvpBtn.onclick = (e) => {
            e.preventDefault();
            if (!isLoggedIn) {
                if (confirm('회원 전용 메뉴입니다. 로그인 하시겠습니까?')) {
                    window.location.href = 'login.html?next=index.html#schedule';
                }
            } else {
                // Original logic for RSVP toggle
                const firstCard = document.querySelector('.schedule-card:not(.break)');
                if (firstCard) {
                    firstCard.click();
                } else {
                    alert("신청 가능한 일정이 없습니다.");
                }
            }
        };
    }

    // Schedule Cards click listener
    const cards = document.querySelectorAll('.schedule-card:not(.break)');
    cards.forEach(card => {
        const oldHandler = card.onclick;
        card.onclick = (e) => {
            if (!isLoggedIn) {
                if (confirm('회원 전용 메뉴입니다. 로그인 하시겠습니까?')) {
                    window.location.href = 'login.html?next=index.html#schedule';
                }
                return;
            }
            // if logged in, let initRSVP handle it or call it here
        };
    });
}

console.log("SNU AI GOLF Script Loaded v6.34");
function initRSVP() {
    const modal = document.getElementById('rsvp-modal');
    if (!modal) return; // 전용 관리자 페이지 등에서는 RSVP 로직 건너뜀

    const closeBtn = document.querySelector('.close-btn');
    const form = document.getElementById('rsvp-form');
    const cards = document.querySelectorAll('.schedule-card:not(.break)');
    const modalSubtitle = document.getElementById('modal-subtitle');
    const rsvpMonthInput = document.getElementById('rsvp-month');
    const rsvpDateInput = document.getElementById('rsvp-date');

    // Open Modal
    cards.forEach(card => {
        card.addEventListener('click', () => {
            const monthEl = card.querySelector('.month');
            const month = (monthEl.getAttribute('data-real-month') || monthEl.textContent).trim();
            const dateEl = card.querySelector('.date');
            const date = (dateEl.getAttribute('data-real-date') || dateEl.textContent).trim();

            const availability = getRSVPAvailability(month);

            if (availability.status === 'not_open') {
                alert(`${month} 라운드 신청은 ${availability.availableFrom}부터 가능합니다.`);
                return;
            }

            modalSubtitle.textContent = `일시: ${month} ${date} `;
            if (availability.status === 'waiting') {
                modalSubtitle.innerHTML += ` <span style="color: #d35400; font-weight: bold; margin-left: 10px;">(현재 대기자 신청 기간입니다)</span>`;
            }

            rsvpMonthInput.value = month;
            rsvpDateInput.value = date;

            modal.style.display = 'block';
        });
    });

    // RSVP Logic handled by card click in checkLogin once it's set up
    // However, initRSVP sets up the modal behavior. 
    // Let's modify initRSVP to not conflict.

    // Close Modal
    closeBtn.onclick = () => {
        modal.style.display = 'none';
        form.reset();
    };

    window.onclick = (event) => {
        if (event.target == modal) {
            modal.style.display = 'none';
            form.reset();
        }
    };

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const availability = getRSVPAvailability(rsvpMonthInput.value);
        const rawName = document.getElementById('name').value;
        const cleanName = (rawName || '').trim();

        const formData = {
            name: cleanName,
            phone: document.getElementById('phone').value,
            status: document.querySelector('input[name="status"]:checked').value,
            sponsor: document.getElementById('sponsor').value,
            month: rsvpMonthInput.value,
            date: rsvpDateInput.value,
            iswaiting: (availability.status === 'waiting')
        };

        try {
            // 중복 신청 확인 (공백 제거 후 검색)
            const { data: existingRSVP, error: checkError } = await supabaseClient
                .from('rsvps')
                .select('id')
                .eq('month', formData.month)
                .eq('date', formData.date)
                .eq('name', cleanName)
                .maybeSingle();

            if (checkError) throw checkError;

            if (existingRSVP) {
                alert(`[${cleanName}] 님은 이미 해당 일정(${formData.month} ${formData.date})에 신청하셨습니다.`);
                return;
            }

            const { error } = await supabaseClient
                .from('rsvps')
                .insert([formData]);

            if (error) throw error;

            alert('참석 신청이 완료되었습니다.');
            modal.style.display = 'none';
            form.reset();

            if (formData.month.startsWith('27년')) {
                CURRENT_RSVP_YEAR = '2027';
                updateYearButtonStyles('rsvp-year-btn', '2027', '#1e3a2b');
            }

            // Refresh public view and admin
            renderPublicRSVPs();
            loadAdminData();
        } catch (error) {
            console.error('Error submitting RSVP:', error);
            alert('저장 실패: ' + error.message);
        }
    });

}

async function loadGroupSessions() {
    const select = document.getElementById('group-session-select');
    if (!select) return;

    try {
        const { data, error } = await supabaseClient
            .from('rsvps')
            .select('month, date')
            .not('month', 'is', null);

        if (error) throw error;

        // 중복 제거 및 정렬
        const sessionMap = new Map();
        data.forEach(item => {
            const key = `${item.month.trim()}|${item.date.trim()}`;
            sessionMap.set(key, `${item.month.trim()} ${item.date.trim()}`);
        });

        // 2027년 세션을 최상단에 배치하고, 각 연도 내에서는 월 순서대로 정렬
        const sortedKeys = Array.from(sessionMap.keys()).sort((a, b) => {
            const is27A = a.startsWith('27년');
            const is27B = b.startsWith('27년');
            if (is27A !== is27B) return is27A ? -1 : 1;
            const mMatchA = a.match(/(\d+)월/);
            const mMatchB = b.match(/(\d+)월/);
            const m1 = mMatchA ? parseInt(mMatchA[1]) : 0;
            const m2 = mMatchB ? parseInt(mMatchB[1]) : 0;
            return m1 - m2;
        });

        select.innerHTML = sortedKeys.map(key =>
            `<option value="${key}">${sessionMap.get(key)}</option>`
        ).join('');

        if (sortedKeys.length > 0) {
            // 초기 로드: 첫 번째 세션의 저장된 조편성 불러오기
            loadSavedGroups(sortedKeys[0]);
        }

        // 선택 변경 시 자동 불러오기
        select.onchange = (e) => {
            loadSavedGroups(e.target.value);
        };

    } catch (err) {
        console.error('Error loading group sessions:', err);
        select.innerHTML = '<option value="">로딩 실패</option>';
    }
}

async function addManualRSVP() {
    const monthRaw = document.getElementById('manual-rsvp-month').value.trim();
    const dateRaw = document.getElementById('manual-rsvp-date').value.trim();
    const nameInput = document.getElementById('manual-rsvp-name').value.trim();
    const status = document.getElementById('manual-rsvp-status').value;

    if (!monthRaw || !dateRaw || !nameInput) {
        alert('월, 일, 이름을 모두 입력해주세요.');
        return;
    }

    // 포맷 보정 (5, 27 -> 5월, 5.27 로 자동 변환)
    const month = monthRaw.includes('월') ? monthRaw : `${monthRaw}월`;
    const dateNum = dateRaw.replace(/[^0-9]/g, ''); // 숫자만 추출
    const date = dateRaw.includes('.') ? dateRaw : `${month.replace('월', '')}.${dateNum}`;

    const names = nameInput.split(',').map(n => n.trim()).filter(n => n);

    try {
        const inserts = names.map(n => ({
            month,
            date,
            name: n,
            status,
            submittedat: new Date().toISOString()
        }));

        const { error } = await supabaseClient
            .from('rsvps')
            .insert(inserts);

        if (error) throw error;

        alert(`[${month} ${date}] ${names.join(', ')}님이 추가되었습니다.`);

        // 필드 초기화 (이름만 초기화해서 연속 입력 편하게)
        document.getElementById('manual-rsvp-name').value = '';

        // 목록 새로고침
        if (typeof loadAdminData === 'function') loadAdminData();
    } catch (err) {
        console.error('Error adding manual RSVP:', err);
        alert('추가 실패: ' + err.message);
    }
}

function initAdminTabs() {
    const tabBtns = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');

    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            tabBtns.forEach(b => b.classList.remove('active'));
            tabContents.forEach(c => c.classList.remove('active'));

            btn.classList.add('active');
            const tabId = btn.getAttribute('data-tab');
            const targetContent = document.getElementById(tabId);
            if (targetContent) targetContent.classList.add('active');

            // 탭 상태 저장
            sessionStorage.setItem('activeAdminTab', tabId);

            // 조편성 탭 선택 시 데이터 로딩
            if (tabId === 'tab-groups') {
                loadGroupSessions();
            }
        });
    });

    // 저장된 탭 상태 복원
    const savedTabId = sessionStorage.getItem('activeAdminTab');
    if (savedTabId) {
        const savedTabBtn = document.querySelector(`.tab-btn[data-tab="${savedTabId}"]`);
        if (savedTabBtn) {
            // timeout을 약간 주어 초기화 로직(DOMContentLoaded 하위 다른 함수들)과 순서 보정
            setTimeout(() => savedTabBtn.click(), 100);
        }
    }
}

function initAdminMemberManagement() {
    const addMemberBtn = document.getElementById('add-member-btn');
    const newMemberTypeSelect = document.getElementById('new-member-type');
    const newMemberRoleInput = document.getElementById('new-member-role');

    if (newMemberTypeSelect) {
        newMemberTypeSelect.addEventListener('change', () => {
            if (newMemberTypeSelect.value === 'executive' || newMemberTypeSelect.value === 'special') {
                newMemberRoleInput.style.display = 'block';
                newMemberRoleInput.placeholder = newMemberTypeSelect.value === 'executive' ? '직책 (예: 회장)' : '설명/직책';
            } else {
                newMemberRoleInput.style.display = 'none';
            }
        });
    }

    if (addMemberBtn) {
        addMemberBtn.addEventListener('click', () => {
            const nameInput = document.getElementById('new-member-name');
            const type = newMemberTypeSelect.value;
            const role = newMemberRoleInput ? newMemberRoleInput.value.trim() : '';
            const name = nameInput.value.trim();

            if (!name) {
                alert('이름을 입력해주세요.');
                return;
            }

            addMember(name, type, role);
            nameInput.value = '';
            if (newMemberRoleInput) newMemberRoleInput.value = '';
        });
    }
}

function initAdminButtons() {
    const adminRefreshBtn = document.getElementById('admin-refresh-btn');
    const adminClearBtn = document.getElementById('admin-clear-btn');
    const adminDownloadBtn = document.getElementById('admin-download-btn');

    if (adminRefreshBtn) {
        adminRefreshBtn.onclick = () => {
            location.reload();
        };
    }

    if (adminClearBtn) {
        adminClearBtn.onclick = async () => {
            if (confirm("정말로 모든 신청 데이터를 삭제하시겠습니까? (Supabase 데이터가 모두 삭제됩니다)")) {
                const { error } = await supabaseClient
                    .from('rsvps')
                    .delete()
                    .neq('id', 0);

                if (error) {
                    alert("삭제 실패: " + error.message);
                } else {
                    loadAdminData();
                    renderPublicRSVPs();
                    alert("초기화되었습니다.");
                }
            }
        };
    }

    if (adminDownloadBtn) {
        adminDownloadBtn.onclick = downloadScorecard;
    }

    const bulkExecBtn = document.getElementById('bulk-exec-btn');
    if (bulkExecBtn) bulkExecBtn.onclick = bulkRegisterExecutives;

    const exportBtn = document.getElementById('admin-export-btn');
    if (exportBtn) exportBtn.onclick = exportData;

    const importTrigger = document.getElementById('admin-import-trigger');
    const importFile = document.getElementById('import-file');
    if (importTrigger && importFile) {
        importTrigger.onclick = () => importFile.click();
        importFile.onchange = (e) => importData(e);
    }
}

// Legacy admin modal logic removed

/* --- Member Management Functions --- */

// initMembers() function removed as data is now managed by Supabase

async function loadMembers() {
    const { data: members, error } = await supabaseClient
        .from('members')
        .select('*');

    if (error) {
        console.error('Error loading members:', error);
        return;
    }

    const execList = document.getElementById('member-list-executive');

    if (execList) execList.innerHTML = '';

    // Filter for executives for the public view (Removed 'special' at user request)
    const executives = members.filter(m => m.type === 'executive');

    if (executives.length === 0) {
        if (execList) execList.innerHTML = '<p style="color:#888; text-align:center; width:100%;">등록된 임원진이 없습니다.</p>';
        return;
    }

    // Sort by name
    executives.sort((a, b) => a.name.localeCompare(b.name, 'ko'));

    executives.forEach(member => {
        const div = document.createElement('div');
        div.className = 'executive-card';
        div.style.padding = '15px 25px';
        div.style.background = '#fefefe';
        div.style.border = '1px solid #e0e0e0';
        div.style.borderRadius = '30px';
        div.style.boxShadow = '0 2px 4px rgba(0,0,0,0.05)';
        div.style.textAlign = 'center';
        div.style.minWidth = '150px';

        div.innerHTML = `
            <div style="font-size: 0.85rem; color: #577b2d; font-weight: bold; margin-bottom: 5px;">${member.role || '임원'}</div>
            <div style="font-size: 1.1rem; font-weight: bold; color: #333;">${member.name}</div>
        `;

        if (execList) {
            execList.appendChild(div);
        }
    });

    // Also populate admin view if open
    loadAdminMembers(members);
}

async function addMember(name, type, role) {
    const { error } = await supabaseClient
        .from('members')
        .insert([{ name, type, role }]);

    if (error) {
        console.error('Error adding member:', error);
        alert('회원 추가 실패: ' + error.message);
        return;
    }

    loadMembers(); // Refresh both views
    if (typeof window.updateMemberSummary === 'function') {
        window.updateMemberSummary();
    }
}

async function deleteMember(name) {
    if (!confirm(`${name}님을 정말 삭제하시겠습니까 ? `)) return;

    const { error } = await supabaseClient
        .from('members')
        .delete()
        .eq('name', name);

    if (error) {
        console.error('Error deleting member:', error);
        alert('삭제 실패');
        return;
    }

    loadMembers();
    if (typeof window.updateMemberSummary === 'function') {
        window.updateMemberSummary();
    }
}

async function updateMemberType(name, newType) {
    let role = '';
    if (newType === 'executive' || newType === 'special') {
        role = prompt(`${name}님의 직책 / 설명을 입력해주세요: `, '');
        if (role === null) return; // User cancelled prompt
    }

    const { error } = await supabaseClient
        .from('members')
        .update({ type: newType, role: role })
        .eq('name', name);

    if (error) {
        console.error('Error updating member type:', error);
        alert('업데이트 실패');
        return;
    }

    loadMembers();
    if (typeof window.updateMemberSummary === 'function') {
        window.updateMemberSummary();
    }
}

async function loadAdminMembers(prefetchedMembers = null) {
    if (isRenderingAdminMembers) return;
    isRenderingAdminMembers = true;

    try {
        const tbody = document.querySelector('#admin-member-table tbody');
        if (!tbody) return;

        // Update summary bar separately
        if (typeof window.updateMemberSummary === 'function') {
            window.updateMemberSummary();
        }

        let members = prefetchedMembers;
        if (!members) {
            const { data, error } = await supabaseClient.from('members').select('*');
            if (error) throw error;
            members = data;
        }

        // Ensure scores are loaded for handicap calculation
        if (G_SCORES_RAW.length === 0) {
            await loadScoresFromSupabase();
        }

        // Clear only after data is fetched to prevent flicker/race overlap
        tbody.innerHTML = '';

        const typeOrder = { 'executive': 1, 'special': 2, 'jeong': 3, 'jun': 4, 'ilban': 5 };
        members.sort((a, b) => {
            if (typeOrder[a.type] !== typeOrder[b.type]) {
                return typeOrder[a.type] - typeOrder[b.type];
            }
            return a.name.localeCompare(b.name, 'ko');
        });

        members.forEach((item) => {
            const tr = document.createElement('tr');
            const isExecutive = item.type === 'executive';
            const stats = getMemberStats(item.name);

            tr.innerHTML = `
            <td style="padding: 10px; border: 1px solid #ddd;">
                <div style="font-weight: bold;">${item.name}</div>
                <div style="font-size: 0.75rem; color: #666; margin-top: 5px; line-height: 1.4;">
                    26년 핸디: <span style="color: #2980b9; font-weight: bold;">${stats.h26}</span><br>
                    총 핸디: <span style="color: #577b2d; font-weight: bold;">${stats.h25}</span>
                </div>
            </td>
            <td style="padding: 10px; border: 1px solid #ddd;">
                <select onchange="updateMemberType('${item.name}', this.value)" style="padding: 4px; border-radius: 4px; border: 1px solid #ddd; width: 100%;">
                    <option value="ilban" ${item.type === 'ilban' ? 'selected' : ''}>일반회원</option>
                    <option value="jeong" ${item.type === 'jeong' ? 'selected' : ''}>정회원</option>
                    <option value="jun" ${item.type === 'jun' ? 'selected' : ''}>준회원</option>
                    <option value="special" ${item.type === 'special' ? 'selected' : ''}>특별회원</option>
                    <option value="executive" ${item.type === 'executive' ? 'selected' : ''}>임원</option>
                </select>
                ${(isExecutive || item.type === 'special') ? `<div style="font-size: 0.75rem; color: #577b2d; margin-top: 4px; font-weight: bold;">직책/설명: ${item.role || '보직없음'}</div>` : ''}
            </td>
            <td style="padding: 10px; border: 1px solid #ddd;">
                <input type="text" value="${item.awardhistory || ''}" onchange="updateMemberAward('${item.name}', this.value)" placeholder="수상 이력 입력" style="width: 100%; padding: 4px; border: 1px solid #ddd;">
            </td>
            <td style="padding: 10px; border: 1px solid #ddd; text-align: center;">
                <button class="cta-button edit-control" onclick="deleteMember('${item.name}')" style="padding: 2px 8px; font-size: 0.8rem; background-color: #e74c3c; min-width: auto;">삭제</button>
            </td>
`;
            tbody.appendChild(tr);
        });
    } catch (err) {
        console.error('Error loading admin members:', err);
    } finally {
        isRenderingAdminMembers = false;
    }
}

async function updateMemberAward(name, value) {
    const { error } = await supabaseClient
        .from('members')
        .update({ awardhistory: value })
        .eq('name', name);

    if (error) console.error('Error updating award history:', error);
}

async function updateRSVPField(id, field, value) {
    try {
        const { error } = await supabaseClient
            .from('rsvps')
            .update({ [field]: value })
            .eq('id', id);

        if (error) throw error;
        console.log(`Field ${field} updated for RSVP ${id}`);

        if (field === 'roundscore') {
            showToast('스코어가 저장되었습니다. 상세 기록실에 반영하려면 상단 파란색 [스코어 등록 (상세 반영)] 버튼을 눌러주세요!', 5000);
        } else {
            showToast('성공적으로 저장되었습니다.');
        }

        // 스폰서 정보가 수정된 경우 명예의 전당 즉시 갱신을 위해 데이터 재로드 유도
        if (field === 'sponsor') {
            renderSponsorHall();
        }
    } catch (err) {
        console.error('Error updating RSVP field:', err);
    }
}

function getMemberStats(name) {
    const csvData = G_SCORES_RAW;
    if (!csvData || csvData.length < 2) return { h25: '-', last: '-', h26: '-' };
    const names = csvData[0];
    const nameIndex = names.findIndex(n => n.trim() === name.trim());

    if (nameIndex === -1) return { h25: '-', last: '-', h26: '-' };

    // 25y Handicap (Row index 1)
    const h25 = csvData[1][nameIndex] || '-';

    // Last Month Score (Latest available non-empty score)
    let last = '-';
    for (let i = csvData.length - 1; i >= 2; i--) {
        const val = csvData[i][nameIndex];
        if (val && val.trim() !== '' && !['0', '0.0', '-'].includes(val.trim())) {
            last = val;
            break;
        }
    }

    // 26y Handicap Calculation (Sum of 26xxxx scores / Round count)
    let sum26 = 0;
    let count26 = 0;
    for (let i = 2; i < csvData.length; i++) {
        const date = csvData[i][1]; // Column index 1 is Date
        if (date && date.trim().startsWith('26')) {
            const val = parseFloat(csvData[i][nameIndex]);
            if (!isNaN(val) && val > 0) {
                sum26 += val;
                count26++;
            }
        }
    }
    const h26 = count26 > 0 ? (sum26 / count26).toFixed(1) : '-';

    return { h25, last, h26 };
}

async function loadAdminData() {
    if (isRenderingAdminData) return;
    isRenderingAdminData = true;

    if (G_SCORES_RAW.length === 0) {
        await loadScoresFromSupabase();
    }

    // 1. RSVP Table Update
    const rsvpTbody = document.querySelector('#admin-table tbody');
    if (rsvpTbody) {
        rsvpTbody.innerHTML = '<tr><td colspan="12" style="text-align:center; padding: 20px;">불러오는 중...</td></tr>';

        // 1. RSVP 및 회원 데이터 함께 가져오기
        const [{ data: rsvps, error: rsvpError }, { data: members, error: memberError }] = await Promise.all([
            supabaseClient.from('rsvps').select('*'),
            supabaseClient.from('members').select('name, type')
        ]);

        if (rsvpError || memberError) {
            console.error('Error loading data:', rsvpError || memberError);
            rsvpTbody.innerHTML = '<tr><td colspan="12" style="text-align:center; padding: 20px; color: red;">실패: ' + (rsvpError?.message || memberError?.message) + '</td></tr>';
            return;
        }

        const memberTypeMap = new Map(members.map(m => [(m.name || '').trim(), m.type]));

        // 우선순위 점수 (낮을수록 높음)
        const getPriorityScore = (name) => {
            const type = memberTypeMap.get((name || '').trim());
            if (type === 'executive' || type === 'jeong' || type === 'special') return 0;
            if (type === 'ilban') return 1;
            return 2; // 준회원 및 기타
        };

        rsvpTbody.innerHTML = '';
        if (rsvps.length === 0) {
            rsvpTbody.innerHTML = '<tr><td colspan="12" style="text-align:center; padding: 20px;">신청 내역이 없습니다.</td></tr>';
        } else {
            // Group by Month/Date (Initialize with GOLF_SCHEDULE to show empty sessions too)
            const groupedData = {};
            if (typeof GOLF_SCHEDULE !== 'undefined') {
                GOLF_SCHEDULE.forEach(sched => {
                    const key = `${sched.month.trim()} ${sched.date.trim()}`;
                    groupedData[key] = [];
                });
            }

            rsvps.reduce((acc, item) => {
                const key = `${item.month.trim()} ${item.date.trim()}`;
                if (!acc[key]) acc[key] = [];
                acc[key].push(item);
                return acc;
            }, groupedData);

            const sortedKeys = Object.keys(groupedData).filter(key => {
                const is2027Key = key.startsWith('27년');
                if (CURRENT_ADMIN_RSVP_YEAR === '2027' && !is2027Key) return false;
                if (CURRENT_ADMIN_RSVP_YEAR === '2026' && is2027Key) return false;
                const monthMatch = key.match(/(\d+)월/);
                const dateMatch = key.match(/\.(\d+)/);
                return Boolean(monthMatch && dateMatch);
            }).sort((a, b) => {
                const parseK = (k) => {
                    const yr = k.startsWith('27년') ? 2027 : 2026;
                    const mm = k.match(/(\d+)월/);
                    const dd = k.match(/\.(\d+)/);
                    return new Date(yr, parseInt(mm[1]) - 1, parseInt(dd[1]));
                };
                return parseK(a) - parseK(b);
            });

            sortedKeys.forEach(key => {
                const items = groupedData[key];
                const headerRow = document.createElement('tr');
                headerRow.style.backgroundColor = "#e8f5e9";
                const attendCount = items.filter(i => i.status === 'attend').length;

                // 5월( 및 27년 11월) 10팀(40명), 3월~11월 정규 라운드는 5팀(20명) 예약으로 정원 고정
                let totalDisplay = items.length;
                const is2027Key = key.startsWith('27년');
                const monthMatch = key.match(/(\d+)월/);
                if (monthMatch) {
                    const monthNum = parseInt(monthMatch[1]);
                    if (monthNum === 5 || (is2027Key && monthNum === 11)) {
                        totalDisplay = 40;
                    } else if (monthNum >= 3 && monthNum <= 11) {
                        totalDisplay = 20;
                    }
                }

                headerRow.innerHTML = `
                    <td colspan="12" style="padding: 10px; border: 1px solid #ddd; font-weight: bold; color: #1e3a2b;">
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <span>${key} (총 ${totalDisplay}명 / 참석 ${attendCount}명)</span>
                            <div style="display: flex; gap: 5px;">
                                <button onclick="autoCalculateAwards('${key}')" class="edit-control" style="background: #c5a059; color: white; border: none; padding: 4px 10px; border-radius: 4px; cursor: pointer; font-size: 0.8rem;">자동 수상 계산</button>
                                <button onclick="syncScoresToRecords('${key}')" class="edit-control" style="background: #2980b9; color: white; border: none; padding: 4px 10px; border-radius: 4px; cursor: pointer; font-size: 0.8rem; font-weight: bold; box-shadow: 0 2px 4px rgba(41,128,185,0.4);">스코어 등록 (상세 반영)</button>
                            </div>
                        </div>
                    </td>
                `;
                rsvpTbody.appendChild(headerRow);

                // 지능형 우선순위 정렬
                // 1. 참석 여부 (참석 > 불참)
                // 2. 우선순위 등급 (임원/정 > 일반/특 > 준)
                // 3. 신청 일시 (선착순)
                items.sort((a, b) => {
                    if (a.status !== b.status) return a.status === 'attend' ? -1 : 1;

                    const scoreA = getPriorityScore(a.name);
                    const scoreB = getPriorityScore(b.name);
                    if (scoreA !== scoreB) return scoreA - scoreB;

                    return new Date(a.submittedat) - new Date(b.submittedat);
                });

                items.forEach((item, index) => {
                    const tr = document.createElement('tr');
                    const stats = getMemberStats(item.name);
                    const memberType = memberTypeMap.get((item.name || '').trim());
                    const typeLabels = {
                        'executive_plus': '임원',
                        'executive': '임원',
                        'jeong': '정회원',
                        'jun': '준회원',
                        'special': '특별회원',
                        'ilban': '일반회원'
                    };
                    const typeLabel = typeLabels[memberType] || '일반';

                    // 대기 여부 자동 판독 (참석자 중 20위 초과 시)
                    let isAutoWaiting = false;
                    if (item.status === 'attend' && (index + 1) > totalDisplay) {
                        isAutoWaiting = true;
                    }

                    tr.innerHTML = `
                        <td style="padding: 10px; border: 1px solid #ddd;">${item.month} ${item.date}</td>
                        <td style="padding: 10px; border: 1px solid #ddd;">
                            ${item.name}
                            ${(item.iswaiting || isAutoWaiting) ? ' <span style="color:#d35400; font-size:0.8rem; font-weight:bold;">(대기)</span>' : ''}
                            <div style="font-size: 0.7rem; color: #888;">#${index + 1} ${typeLabel}</div>
                        </td>
                        <td style="padding: 10px; border: 1px solid #ddd;">${item.phone || '-'}</td>
                        <td style="padding: 10px; border: 1px solid #ddd; color: ${item.status === 'attend' ? 'green' : (item.status === 'sponsor_only' ? '#8e44ad' : 'red')}; font-weight: bold;">
                            ${item.status === 'attend' ? ((item.iswaiting || isAutoWaiting) ? '참석대기' : '참석확정') : (item.status === 'sponsor_only' ? '스폰전용' : '불참')}
                        </td>
                        <td style="padding: 5px; border: 1px solid #ddd;">
                            <input type="text" value="${item.sponsor || ''}" onchange="updateRSVPField(${item.id}, 'sponsor', this.value)" placeholder="스폰 내용" style="width: 100%; min-width: 65px; padding: 4px; border: 1px solid #ddd;">
                        </td>
                        <td style="padding: 5px; border: 1px solid #ddd; text-align: center;">
                            ${item.status === 'attend' ? `<input type="text" value="${item.roundscore || ''}" onchange="updateRSVPField(${item.id}, 'roundscore', this.value)" style="width: 40px; padding: 4px; text-align: center; border: 1px solid #ddd;">` : '-'}
                        </td>
                        <td style="padding: 10px; border: 1px solid #ddd; text-align: center;">${stats.h26}</td>
                        <td style="padding: 5px; border: 1px solid #ddd; text-align: center;">
                            ${item.status === 'attend' ? `<input type="text" value="${item.roundaward || ''}" onchange="updateRSVPField(${item.id}, 'roundaward', this.value)" placeholder="우승 등" style="width: 70px; padding: 4px; border: 1px solid #ddd;">` : '-'}
                        </td>
                        <td style="padding: 10px; border: 1px solid #ddd; text-align: center;">${stats.last}</td>
                        <td style="padding: 10px; border: 1px solid #ddd; text-align: center;">${stats.h25}</td>
                        <td style="padding: 10px; border: 1px solid #ddd;">
                            ${(() => {
                                if (!item.submittedat) return '-';
                                const d = new Date(item.submittedat);
                                if (isNaN(d.getTime())) return '-';
                                const mm = String(d.getMonth() + 1).padStart(2, '0');
                                const dd = String(d.getDate()).padStart(2, '0');
                                const hh = String(d.getHours()).padStart(2, '0');
                                const min = String(d.getMinutes()).padStart(2, '0');
                                return `${mm}.${dd} ${hh}:${min}`;
                            })()}
                        </td>
                        <td style="padding: 10px; border: 1px solid #ddd; text-align: center;">
                            <button onclick="deleteRSVP(${item.id})" class="edit-control" style="background: #e74c3c; color: white; border: none; padding: 4px 8px; border-radius: 4px; cursor: pointer; font-size: 0.8rem;">삭제</button>
                        </td>
`;
                    rsvpTbody.appendChild(tr);
                });
            });
        }
    }

    // 2. Score Table (Full View) for Admin
    const scoreContainer = document.getElementById('admin-score-table-container');
    if (scoreContainer) {
        if (G_SCORES_RAW.length > 0) {
            renderTable(G_SCORES_RAW, scoreContainer, true);
        } else {
            loadScoresFromSupabase().then(data => {
                renderTable(data, scoreContainer, true);
            });
        }
    }
    isRenderingAdminData = false;
}

async function renderPublicRSVPs() {
    const container = document.getElementById('public-rsvp-container');
    if (!container) return;

    if (G_SCORES_RAW.length === 0) {
        await loadScoresFromSupabase();
    }

    // 1. RSVP 및 회원 데이터 함께 가져오기
    const [{ data, error }, { data: members, error: memberError }] = await Promise.all([
        supabaseClient.from('rsvps').select('*'),
        supabaseClient.from('members').select('name, type')
    ]);

    if (error || memberError) {
        console.error('Error rendering public RSVPs:', error || memberError);
        return;
    }

    G_CACHED_RSVPS = data || [];
    const publicData = (data || []).filter(item => !item.name.includes('기부천사'));

    if (publicData.length === 0) {
        container.innerHTML = '<div style="text-align:center; padding: 40px; color:#888;">아직 신청 내역이 없습니다.</div>';
        return;
    }

    const memberTypeMap = new Map(members.map(m => [(m.name || '').trim(), m.type]));
    const getPriorityScore = (name) => {
        const type = memberTypeMap.get((name || '').trim());
        if (type === 'executive' || type === 'jeong' || type === 'special') return 0;
        if (type === 'ilban') return 1;
        return 2;
    };

    const groupedData = publicData.reduce((acc, item) => {
        const key = `${item.month.trim()} ${item.date.trim()}`;
        if (!acc[key]) acc[key] = [];
        acc[key].push(item);
        return acc;
    }, {});

    const sortedKeys = Object.keys(groupedData).filter(key => {
        const is2027Key = key.startsWith('27년');
        if (CURRENT_RSVP_YEAR === '2027' && !is2027Key) return false;
        if (CURRENT_RSVP_YEAR === '2026' && is2027Key) return false;

        const monthMatch = key.match(/(\d+)월/);
        const dateMatch = key.match(/\.(\d+)/);
        if (monthMatch && dateMatch) {
            const yr = is2027Key ? 2027 : 2026;
            const m = parseInt(monthMatch[1]) - 1; // 0-indexed
            const d = parseInt(dateMatch[1]);
            const eventDate = new Date(yr, m, d);

            const today = new Date();
            today.setHours(0, 0, 0, 0);

            return eventDate >= today;
        }
        return false;
    }).sort((a, b) => {
        const parseK = (k) => {
            const yr = k.startsWith('27년') ? 2027 : 2026;
            const mm = k.match(/(\d+)월/);
            const dd = k.match(/\.(\d+)/);
            return new Date(yr, parseInt(mm[1]) - 1, parseInt(dd[1]));
        };
        return parseK(a) - parseK(b);
    }).slice(0, 2); // Only take the nearest 2

    container.innerHTML = '';

    if (sortedKeys.length === 0) {
        container.innerHTML = `<div style="text-align:center; padding: 40px; color:#888;">${CURRENT_RSVP_YEAR}년 예정된 라운드 신청 내역이 아직 없습니다. 위 연간 일정 카드를 클릭하여 신청하실 수 있습니다.</div>`;
    }

    sortedKeys.forEach(key => {
        const items = groupedData[key];

        // 정원 계산 (5월 및 27년 11월 10팀-40명, 3월~11월 5팀-20명 고정)
        let totalCapacity = 20;
        const is2027Key = key.startsWith('27년');
        const monthMatch = key.match(/(\d+)월/);
        if (monthMatch) {
            const mNum = parseInt(monthMatch[1]);
            if (mNum === 5 || (is2027Key && mNum === 11)) {
                totalCapacity = 40;
            } else if (mNum < 3 || mNum > 11) {
                totalCapacity = 999; // 2월 등 예측 불가능한 일정 예외
            }
        }

        // 지능형 우선순위 정렬
        items.sort((a, b) => {
            if (a.status !== b.status) return a.status === 'attend' ? -1 : 1;
            const scoreA = getPriorityScore(a.name);
            const scoreB = getPriorityScore(b.name);
            if (scoreA !== scoreB) return scoreA - scoreB;
            return new Date(a.submittedat) - new Date(b.submittedat);
        });

        const monthDiv = document.createElement('div');
        monthDiv.className = 'public-rsvp-month';
        monthDiv.style.marginBottom = '30px';

        const h3 = document.createElement('h3');
        h3.style.color = '#1e3a2b';
        h3.style.borderBottom = '2px solid #577b2d';
        h3.style.paddingBottom = '5px';
        h3.style.marginBottom = '15px';
        const attendCount = items.filter(i => i.status === 'attend').length;
        h3.textContent = `${key} (총 ${totalCapacity === 999 ? items.length : totalCapacity} 명 / 참석 ${attendCount}명)`;
        monthDiv.appendChild(h3);

        const list = document.createElement('div');
        list.style.display = 'grid';
        list.style.gridTemplateColumns = 'repeat(auto-fill, minmax(280px, 1fr))';
        list.style.gap = '15px';

        const cardItems = items.filter(i => i.status === 'attend' || i.status === 'absent');
        cardItems.forEach((item, idx) => {
            const stats = getMemberStats(item.name);
            const card = document.createElement('div');
            card.className = 'public-rsvp-card';
            card.style.background = '#fff';
            card.style.padding = '15px';
            card.style.borderRadius = '10px';
            card.style.boxShadow = '0 2px 8px rgba(0,0,0,0.05)';
            card.style.border = '1px solid #eee';

            let isAutoWaiting = (item.status === 'attend' && (idx + 1) > totalCapacity);

            card.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                    <span style="font-weight: bold; font-size: 1.1rem; color: #333;">
                        ${item.name}
                        ${(item.iswaiting || isAutoWaiting) ? ' <span style="font-size: 0.8rem; color: #d35400;">(대기)</span>' : ''}
                    </span>
                    <span style="padding: 2px 8px; border-radius: 20px; font-size: 0.8rem; font-weight: bold; background: ${item.status === 'attend' ? '#e8f5e9' : '#ffebee'}; color: ${item.status === 'attend' ? '#2e7d32' : '#c62828'};">
                        ${item.status === 'attend' ? ((item.iswaiting || isAutoWaiting) ? '참석대기' : '참석확정') : '불참'}
                    </span>
                </div>
    <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; border-top: 1px solid #f5f5f5; pt: 10px; margin-top: 10px; padding-top: 10px;">
        <div style="text-align: center;">
            <div style="font-size: 0.7rem; color: #888;">25년 핸디</div>
            <div style="font-weight: bold; color: #577b2d;">${stats.h25}</div>
        </div>
        <div style="text-align: center; border-left: 1px solid #f5f5f5; border-right: 1px solid #f5f5f5;">
            <div style="font-size: 0.7rem; color: #888;">이전 스코어</div>
            <div style="font-weight: bold; color: #d35400;">${stats.last}</div>
        </div>
        <div style="text-align: center;">
            <div style="font-size: 0.7rem; color: #888;">26년 핸디</div>
            <div style="font-weight: bold; color: #2980b9;">${stats.h26}</div>
        </div>
    </div>
`;
            list.appendChild(card);
        });

        monthDiv.appendChild(list);

        // 스폰서 정보 표시
        const sponsors = items.filter(i => i.sponsor && i.sponsor.trim() !== '');
        if (sponsors.length > 0) {
            const sponsorBox = document.createElement('div');
            sponsorBox.style.marginTop = '20px';
            sponsorBox.style.padding = '15px';
            sponsorBox.style.background = '#f1f8e9';
            sponsorBox.style.borderRadius = '8px';
            sponsorBox.style.border = '1px dashed #577b2d';

            sponsorBox.innerHTML = `
                <h4 style="margin: 0 0 10px 0; color: #2e7d32; display: flex; align-items: center;">
                    <span style="margin-right: 8px;">🎁</span> 이달의 스폰서
                </h4>
    <div style="display: flex; flex-wrap: wrap; gap: 10px;">
        ${sponsors.sort((a, b) => {
            const order = key.startsWith('11월')
                ? ['현성호', '김종세', '김대욱', '박철호', '정민호', '박청산', '정진우', '정대규', '전은미', '이문형', '정지환', '신수희', '이영규', '신소우', '조호진', '골프회']
                : ['골프회', '원우회', '김대욱', '정민호', '박철호', '전은미', '현성호', '이문형', '이영규', '조중규', '남서우', '박청산'];
            const idxA = order.indexOf(a.name);
            const idxB = order.indexOf(b.name);
            if (idxA > -1 && idxB > -1) return idxA - idxB;
            if (idxA > -1) return -1;
            if (idxB > -1) return 1;
            return a.name.localeCompare(b.name, 'ko');
        }).map(s => `
                        <div style="background: #fff; padding: 5px 12px; border-radius: 20px; font-size: 0.9rem; border: 1px solid #c8e6c9; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
                            <span style="font-weight: bold; color: #1b5e20;">${s.name}</span>: ${s.sponsor}
                        </div>
                    `).join('')}
    </div>
`;
            monthDiv.appendChild(sponsorBox);
        }

        container.appendChild(monthDiv);
    });

    // 명예의 전당 및 스폰서 렌더링 추가 (가져온 전체 데이터를 재사용하여 속도 최적화)
    renderSponsorHall(data);
    renderAwardsHall(data);
}

function parseCSV(text) {
    const lines = text.trim().split('\n');
    const data = lines.map(line => line.split(','));

    // 회원명 정렬 (Column 3부터가 회원 이름)
    if (data.length > 0) {
        const header = data[0];
        const memberInfo = [];

        // 3번째 열부터 끝까지 회원 데이터 추출
        for (let j = 3; j < header.length; j++) {
            const memberColumn = data.map(row => row[j]);
            memberInfo.push({
                name: header[j],
                columnData: memberColumn
            });
        }

        // 가나다 순으로 정렬
        memberInfo.sort((a, b) => a.name.localeCompare(b.name, 'ko'));

        // 정렬된 순서대로 데이터 재조합
        const newData = data.map(row => row.slice(0, 3));
        memberInfo.forEach(info => {
            info.columnData.forEach((val, i) => {
                newData[i].push(val);
            });
        });
        return newData;
    }
    return data;
}

function renderTable(data, container, isAdmin = false, yearFilter = 'all') {
    if (!data || data.length === 0) {
        container.innerHTML = '<div class="loading-spinner">데이터가 없습니다.</div>';
        return;
    }

    const table = document.createElement('table');
    table.id = isAdmin ? 'admin-score-table' : 'score-table';

    let headerRowData = data[0];
    let allBodyRows = data.slice(2);

    // Sort body rows by Date (Index 1) in descending order (Latest First)
    allBodyRows.sort((a, b) => {
        const dateA = String(a[1] || '').trim();
        const dateB = String(b[1] || '').trim();
        return dateB.localeCompare(dateA);
    });

    // Calculate Handicap Rows (Total, 2025, 2026, 2027) from ALL rows
    const totalHDRow = ['Total', 'Handicap', 'Avg'];
    const h25HDRow = ['2025', 'Handicap', 'CC/HD'];
    const h26HDRow = ['2026', 'Handicap', 'Avg'];
    const h27HDRow = ['2027', 'Handicap', 'Avg'];

    const originalH25 = data[1];

    for (let j = 3; j < headerRowData.length; j++) {
        let tSum = 0, tCount = 0;
        let s26Sum = 0, s26Count = 0;
        let s27Sum = 0, s27Count = 0;

        allBodyRows.forEach(row => {
            const val = parseFloat(row[j]);
            if (!isNaN(val) && val > 0) {
                tSum += val;
                tCount++;
                const dStr = String(row[1] || '').trim();
                if (dStr.startsWith('26')) {
                    s26Sum += val;
                    s26Count++;
                } else if (dStr.startsWith('27')) {
                    s27Sum += val;
                    s27Count++;
                }
            }
        });
        totalHDRow.push(tCount > 0 ? (tSum / tCount).toFixed(1) : '-');
        h26HDRow.push(s26Count > 0 ? (s26Sum / s26Count).toFixed(1) : '-');
        h27HDRow.push(s27Count > 0 ? (s27Sum / s27Count).toFixed(1) : '-');
        h25HDRow.push(originalH25[j] || '-');
    }

    const handicapRows = [totalHDRow, h25HDRow, h26HDRow, h27HDRow];

    // Apply yearFilter for displayed body rows
    let bodyRowsData = allBodyRows;
    if (!isAdmin) {
        bodyRowsData = [];
    } else if (yearFilter && yearFilter !== 'all') {
        const prefix = String(yearFilter).slice(-2);
        bodyRowsData = allBodyRows.filter(row => String(row[1] || '').trim().startsWith(prefix));
    }

    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    headerRow.className = 'score-header-row';

    headerRowData.forEach((cell, index) => {
        const th = document.createElement('th');
        th.textContent = cell.trim();
        if (index < 3) th.classList.add('sticky-col');
        headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');

    handicapRows.forEach((row, rowIndex) => {
        const hRow = document.createElement('tr');
        hRow.className = 'score-sub-header-row';
        if (rowIndex === 0) hRow.classList.add('total-hd-row');
        if (rowIndex === 1) hRow.classList.add('y25-hd-row');
        if (rowIndex === 2) hRow.classList.add('y26-hd-row');
        if (rowIndex === 3) hRow.classList.add('y27-hd-row');

        row.forEach((cell, index) => {
            const td = document.createElement('td');
            td.textContent = cell.trim();
            if (index < 3) td.classList.add('sticky-col');
            hRow.appendChild(td);
        });
        tbody.appendChild(hRow);
    });

    if (isAdmin) {
        bodyRowsData.forEach(rowData => {
            const tr = document.createElement('tr');
            const venue = rowData[2] || '';
            if (venue.includes('취소') || venue.includes('휴장')) {
                tr.className = 'cancel-row';
            }

            rowData.forEach((cell, index) => {
                const td = document.createElement('td');
                td.textContent = cell.trim();
                if (index < 3) {
                    td.classList.add('sticky-col');
                }
                tr.appendChild(td);
            });
            tbody.appendChild(tr);
        });
    }

    table.appendChild(tbody);
    container.innerHTML = '';
    container.appendChild(table);

    // Style refinements can now be handled via CSS Classes in style.css
    if (isAdmin) {
        table.classList.add('admin-score-table-styled');
    }
}

function downloadScorecard() {
    try {
        const csvContent = G_SCORES_RAW.map(row => row.join(',')).join('\n');
        const encodedUri = "data:text/csv;charset=utf-8,%EF%BB%BF" + encodeURIComponent(csvContent);

        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", "snu_golf_scorecard.csv");
        document.body.appendChild(link);

        link.click();

        setTimeout(() => {
            document.body.removeChild(link);
        }, 500);

        alert("원격 서버가 아닌 로컬 환경에서 실행 중인 경우, 브라우저 보안 정책에 따라 파일 다운로드 버튼이 작동하지 않을 수 있습니다.\n\n이 경우, 현재 폴더에 있는 'scores.csv' 파일을 직접 엑셀로 열어 수정해 주세요.");
    } catch (err) {
        console.error("Download failed:", err);
        alert("다운로드 중 오류가 발생했습니다. 현재 폴더의 'scores.csv' 파일을 직접 열어주세요.\n오류: " + err.message);
    }
}

/* --- Group Assignment Logic --- */

function shuffleArray(array) {
    const newArr = [...array];
    for (let i = newArr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [newArr[i], newArr[j]] = [newArr[j], newArr[i]];
    }
    return newArr;
}

async function syncScoresToRecords(sessionKey) {
    if (!confirm(`'${sessionKey}'의 현재 입력된 참석자 스코어 데이터를 '상세 스코어 기록실(DB)'로 전송하여 반영하시겠습니까?\n\n이 작업을 수행해야 상세 스코어 관리 페이지 및 연간 핸디캡 랭킹에 공식 집계됩니다.`)) return;

    try {
        const [month, datePart] = sessionKey.split(' ');
        const { data: rsvps, error } = await supabaseClient
            .from('rsvps')
            .select('*')
            .eq('month', month)
            .eq('date', datePart);

        if (error) throw error;
        if (!rsvps || rsvps.length === 0) {
            alert("해당 일정의 신청 데이터가 없습니다.");
            return;
        }

        // 2. Parse Date into YYMMDD format
        let yymmdd = '';
        const mMatch = month.match(/(\d+)/);
        const dArr = datePart.split('.');
        if (mMatch && dArr.length > 0) {
            const m = mMatch[1].padStart(2, '0');
            const d = (dArr.length > 1 ? dArr[1] : dArr[0]).padStart(2, '0');
            yymmdd = `26${m}${d}`;
        } else {
            yymmdd = prompt("기록에 사용할 날짜(YYMMDD)를 입력해주세요:", "260527");
            if (!yymmdd) return;
        }

        // 3. Prepare Score Map (Object for Supabase JSONB)
        const scores_data = {};
        rsvps.forEach(r => {
            if (r.roundscore && r.roundscore.trim() !== '') {
                scores_data[r.name.trim()] = r.roundscore.trim();
            }
        });

        if (Object.keys(scores_data).length === 0) {
            alert("입력된 스코어가 없습니다. 먼저 참석 현황에서 스코어를 입력해주세요.");
            return;
        }

        // 4. Check if a round with the same date already exists
        const { data: existingRound, error: existError } = await supabaseClient
            .from('scores')
            .select('round_count')
            .eq('date', yymmdd)
            .limit(1);

        if (existError) throw existError;

        let targetCount;
        if (existingRound && existingRound.length > 0) {
            targetCount = existingRound[0].round_count;
            if (!confirm(`'${yymmdd}' 날짜의 라운드 기록이 이미 존재합니다. (회차: ${targetCount})\n기존 기록에 현재 스코어 데이터를 덮어쓰시겠습니까?`)) {
                return;
            }
        } else {
            // Get Max Round Count from DB to compute next count
            const { data: lastScore, error: countError } = await supabaseClient
                .from('scores')
                .select('round_count')
                .order('round_count', { ascending: false })
                .limit(1);
            
            if (countError) throw countError;
            targetCount = (lastScore && lastScore.length > 0) ? lastScore[0].round_count + 1 : 1;
        }

        // 5. Upsert to Supabase
        let venue = "신원CC";
        if (yymmdd.startsWith('2602')) venue = "소노펠리체CC in 하롱베이";
        else if (yymmdd === "260403") venue = "아시아나CC 서코스";
        else if (yymmdd === "261011") venue = "샴발라CC";
        const { error: saveError } = await supabaseClient
            .from('scores')
            .upsert([{
                round_count: targetCount,
                date: yymmdd,
                venue: venue,
                scores_data: scores_data
            }], { onConflict: 'round_count' });

        if (saveError) throw saveError;

        alert(`'${yymmdd}' 스코어 ${Object.keys(scores_data).length}건이 성공적으로 DB에 저장되었습니다.\n상세 페이지에서 확인하실 수 있습니다.`);
        
        if (typeof loadAdminData === 'function') loadAdminData();

    } catch (err) {
        console.error('Score sync failed:', err);
        alert('동기화 실패: ' + err.message);
    }
}

// Auto-fix for Feb Venue names in localStorage (one-time cleanup)
(function fixFebVenues() {
    try {
        const addedRoundsRaw = localStorage.getItem('snu_golf_added_rounds');
        if (!addedRoundsRaw) return;

        const addedRounds = JSON.parse(addedRoundsRaw);
        let modified = false;
        const fixedRounds = addedRounds.map(round => {
            // Index 1 is Date (YYMMDD), Index 2 is Venue
            if (round[1] && round[1].startsWith('2602') && round[2] === "신원CC") {
                round[2] = "소노펠리체CC in 하롱베이";
                modified = true;
            }
            return round;
        });

        if (modified) {
            localStorage.setItem('snu_golf_added_rounds', JSON.stringify(fixedRounds));
            console.log('February venues auto-fixed in localStorage');
        }
    } catch (e) { console.error('Venue fix failed:', e); }
})();

/**
 * 6월 이후 조편성 시 과거 기록을 바탕으로 중복 편성을 최소화하는 로직입니다.
 * 1. DB에서 모든 과거 조편성 데이터를 가져와 멤버간 만난 횟수를 카운트합니다.
 * 2. 현재 신청 인원을 대상으로 무작위 셔플 후, 상호 만난 횟수의 총합(Score)을 구합니다.
 * 3. 무작위 스왑을 통해 이 Score를 최소화하는 조를 찾아 결과로 반환합니다.
 */

async function fetchPairingHistory() {
    try {
        const { data, error } = await supabaseClient
            .from('group_assignments')
            .select('groups_data');
        
        if (error) throw error;
        
        const historyMap = {}; // { "NameA": { "NameB": count, ... } }
        
        data.forEach(session => {
            const groups = session.groups_data || [];
            groups.forEach(group => {
                for (let i = 0; i < group.length; i++) {
                    const p1 = group[i].trim();
                    if (!historyMap[p1]) historyMap[p1] = {};
                    for (let j = 0; j < group.length; j++) {
                        if (i === j) continue;
                        const p2 = group[j].trim();
                        historyMap[p1][p2] = (historyMap[p1][p2] || 0) + 1;
                    }
                }
            });
        });
        
        return historyMap;
    } catch (err) {
        console.error("Error fetching pairing history:", err);
        return {};
    }
}

function calculateGroupingScore(groups, historyMap) {
    let totalScore = 0;
    groups.forEach(group => {
        for (let i = 0; i < group.length; i++) {
            const p1 = group[i];
            const p1History = historyMap[p1] || {};
            for (let j = i + 1; j < group.length; j++) {
                const p2 = group[j];
                totalScore += (p1History[p2] || 0);
            }
        }
    });
    return totalScore;
}

function generateOptimizedGroups(attendList, historyMap) {
    // 1. Initial random shuffle and grouping
    let bestGroups = splitIntoOptimalGroups(shuffleArray([...attendList]));
    let bestScore = calculateGroupingScore(bestGroups, historyMap);
    
    console.log("Initial Grouping Score (Repeats):", bestScore);
    if (bestScore === 0) return bestGroups; // Already perfect variety

    // 2. Optimization Loop (Hill Climbing)
    const iterations = 1500;
    let currentGroups = bestGroups.map(g => [...g]);
    
    for (let i = 0; i < iterations; i++) {
        // Randomly pick two groups and swap one member from each
        const gIdx1 = Math.floor(Math.random() * currentGroups.length);
        const gIdx2 = Math.floor(Math.random() * currentGroups.length);
        if (gIdx1 === gIdx2) continue;
        
        const group1 = currentGroups[gIdx1];
        const group2 = currentGroups[gIdx2];
        
        const mIdx1 = Math.floor(Math.random() * group1.length);
        const mIdx2 = Math.floor(Math.random() * group2.length);
        
        // Swap
        const name1 = group1[mIdx1];
        const name2 = group2[mIdx2];
        
        group1[mIdx1] = name2;
        group2[mIdx2] = name1;
        
        const currentScore = calculateGroupingScore(currentGroups, historyMap);
        
        if (currentScore < bestScore) {
            bestScore = currentScore;
            bestGroups = currentGroups.map(g => [...g]);
        } else {
            // Revert swap
            group1[mIdx1] = name1;
            group2[mIdx2] = name2;
        }
    }
    
    console.log("Final Optimized Grouping Score (Repeats):", bestScore);
    return bestGroups;
}

async function assignGroups(mode) {
    const sessionVal = document.getElementById('group-session-select').value;
    if (!sessionVal) {
        alert("조편성할 일시를 먼저 선택해주세요.");
        return;
    }

    if (mode === 'sample') {
        const { data: members, error } = await supabaseClient.from('members').select('name');
        if (error) return;
        const participants = members.map(m => m.name);
        if (participants.length === 0) return;
        const shuffled = shuffleArray(participants);
        const groups = splitIntoOptimalGroups(shuffled);
        renderGroups(groups);
        return;
    }

    // mode === 'rsvp' (현재 신청자 기반 조편성)
    try {
        const [month, date] = sessionVal.split('|');
        const { data: rsvps, error: rsvpError } = await supabaseClient
            .from('rsvps')
            .select('name')
            .eq('month', month.trim())
            .eq('date', date.trim())
            .eq('status', 'attend');
        if (rsvpError) throw rsvpError;

        const attendList = [...new Set(rsvps.map(r => r.name.trim()))];
        if (attendList.length === 0) {
            alert("조편성할 인원(참석 확정자)이 없습니다.");
            return;
        }

        // --- [Logic] DB에 저장된 조편성을 기준으로 유지 ---
        let baseGroups = [];
        const { data: saved, error: savedError } = await supabaseClient
            .from('group_assignments')
            .select('groups_data')
            .eq('session_key', sessionVal)
            .maybeSingle();

        if (savedError) console.error("기존 조편성 확인 오류:", savedError);
        if (saved && saved.groups_data && saved.groups_data.length > 0) {
            baseGroups = saved.groups_data;
            console.log("Using saved database state as grouping base.");
        }

        if (baseGroups.length > 0) {
            // [INCREMENTAL Update] 기존 조편성 유지 로직
            
            // 1. 기존 조에서 현재 불참하는 인원 제거
            let updatedGroups = baseGroups.map(group => 
                group.filter(name => attendList.includes(name.trim()))
            ).filter(group => group.length > 0);

            // 2. 현재 조에 편성되지 않은 새로운 인원 찾기
            const assignedNames = updatedGroups.flat();
            const newParticipants = attendList.filter(name => !assignedNames.includes(name));

            if (newParticipants.length > 0) {
                // 3. 새 인원을 기존 조 중 빈자리(4인 미만)가 있는 곳에 먼저 채우기
                newParticipants.forEach(person => {
                    let targetGroup = updatedGroups.find(g => g.length < 4);
                    if (targetGroup) {
                        targetGroup.push(person);
                    } else {
                        // 모든 조가 4명이면 새로운 조 생성
                        updatedGroups.push([person]);
                    }
                });
                alert(`기존 조편성을 유지하며 새로운 신청자(${newParticipants.length}명)를 추가하였습니다.`);
            } else {
                alert("조편성 결과가 유지되었으며, 변경된 사항이 없습니다.");
            }
            
            renderGroups(updatedGroups);
        } else {
            // [Initial Setup] 저장된 데이터가 전혀 없으면 새로 고침
            const monthNum = parseInt(month.replace(/[^0-9]/g, ''));
            
            // 6월~11월 사이이며 모드가 'rsvp'일 때 지능형 조편성 적용
            if (monthNum >= 6 && monthNum <= 11 && mode === 'rsvp') {
                console.log(`Intelligent Grouping for ${monthNum}월...`);
                const historyMap = await fetchPairingHistory();
                const optimizedGroups = generateOptimizedGroups(attendList, historyMap);
                renderGroups(optimizedGroups);
                showToast(`${monthNum}월 중복 최소화 조편성이 완료되었습니다.`);
            } else {
                const shuffled = shuffleArray(attendList);
                const groups = splitIntoOptimalGroups(shuffled);
                renderGroups(groups);
            }
        }
    } catch (err) {
        console.error("조편성 실패:", err);
        alert("조편성 중 오류가 발생했습니다.");
    }
}

// 조편성 데이터 저장
async function saveGroups() {
    const sessionVal = document.getElementById('group-session-select').value;
    if (!sessionVal) {
        alert("저장할 일시를 선택해주세요.");
        return;
    }

    const groups = [];
    document.querySelectorAll('#group-assignment-result > div').forEach((groupDiv, index) => {
        if (!groupDiv.id || !groupDiv.id.startsWith('group-card-')) return;
        const groupMembers = [];
        groupDiv.querySelectorAll('ul li .member-name').forEach(nameSpan => {
            groupMembers.push(nameSpan.textContent.trim());
        });
        if (groupMembers.length > 0) {
            groups.push(groupMembers);
        }
    });

    if (groups.length === 0) {
        alert("저장할 조편성 데이터가 없습니다.");
        return;
    }

    try {
        const { error } = await supabaseClient
            .from('group_assignments')
            .upsert({
                session_key: sessionVal,
                groups_data: groups,
                updated_at: new Date().toISOString()
            });

        if (error) throw error;
        alert("조편성이 성공적으로 저장되었습니다.");
    } catch (err) {
        console.error("저장 실패:", err);
        alert("저장에 실패했습니다: " + err.message);
    }
}

// 저장된 조편성 불러오기
async function loadSavedGroups(sessionKey) {
    if (!sessionKey) return;
    try {
        const { data, error } = await supabaseClient
            .from('group_assignments')
            .select('groups_data')
            .eq('session_key', sessionKey)
            .maybeSingle();

        if (error) throw error;
        if (data && data.groups_data) {
            renderGroups(data.groups_data);
        } else {
            // 저장된 데이터가 없으면 비움
            const container = document.getElementById('group-assignment-result');
            if (container) {
                container.innerHTML = `
                    <div style="grid-column: 1/-1; text-align: center; color: #aaa; padding: 60px; border: 2px dashed #eee; border-radius: 12px;">
                        <i class="fa-solid fa-users-viewfinder" style="font-size: 3rem; margin-bottom: 20px; color: #eee;"></i>
                        <p>저장된 조편성이 없습니다. 조편성을 시작하세요.</p>
                    </div>`;
            }
        }
    } catch (err) {
        console.error("불러오기 실패:", err);
    }
}

/**
 * 3-4인 기반 지능형 그룹 분할 알고리즘
 */
function splitIntoOptimalGroups(shuffled) {
    const total = shuffled.length;
    const groups = [];

    // 예외 처리: 인원이 너무 적은 경우
    if (total <= 4) {
        return [shuffled];
    }

    // 4인 조 개수를 최대한 확보하면서, 나머지가 3명 이상이 되도록 조정
    // 수학적 원리: 4x + 3y = total 을 만족하는 정수 x, y 찾기 (x는 최대화)
    let num4 = Math.floor(total / 4);
    let remainder = total % 4;

    if (remainder === 1) {
        // 4*n + 1 => 4*(n-2) + 3*3 (3인조 3개 생성)
        if (num4 >= 2) {
            num4 -= 2;
        } else {
            // 인원이 5명인 경우 등 특수 케이스 (3+2 로 나뉘는 대신 5명 한 조 또는 3+2 알림)
            return [shuffled];
        }
    } else if (remainder === 2) {
        // 4*n + 2 => 4*(n-1) + 3*2 (3인조 2개 생성)
        if (num4 >= 1) {
            num4 -= 1;
        } else {
            // 인원이 6명인 경우 (3+3)
            num4 = 0;
        }
    } else if (remainder === 3) {
        // 4*n + 3 => 4*n + 3*1 (3인조 1개 생성)
        // num4 유지
    }

    let currentIndex = 0;
    // 4인조 배치
    for (let i = 0; i < num4; i++) {
        groups.push(shuffled.slice(currentIndex, currentIndex + 4));
        currentIndex += 4;
    }
    // 남은 인원을 3인조로 배치
    while (currentIndex < total) {
        groups.push(shuffled.slice(currentIndex, currentIndex + 3));
        currentIndex += 3;
    }

    return groups;
}

function renderGroups(groups) {
    const container = document.getElementById('group-assignment-result');
    if (!container) return;

    // Get current session key to lookup tee times
    const sessionKey = document.getElementById('group-session-select')?.value;
    const teeTimes = (typeof GOLF_TEE_TIMES !== 'undefined' && sessionKey) ? GOLF_TEE_TIMES[sessionKey] : [];

    container.innerHTML = '';
    let copyText = "[조편성 결과]\n\n";

    groups.forEach((group, index) => {
        const teeTime = (teeTimes && teeTimes[index]) ? teeTimes[index] : "";
        const div = document.createElement('div');
        div.id = `group-card-${index}`;
        div.className = 'group-card';
        div.style.background = '#fff';
        div.style.padding = '8px 5px';
        div.style.borderRadius = '8px';
        div.style.border = '1px solid #ddd';
        div.style.boxShadow = '0 2px 4px rgba(0,0,0,0.05)';
        div.style.transition = 'all 0.2s';

        // Drop Event Listeners (Desktop)
        div.ondragover = (e) => {
            e.preventDefault();
            div.classList.add('drag-over');
        };
        div.ondragleave = () => div.classList.remove('drag-over');
        div.ondrop = (e) => {
            e.preventDefault();
            div.classList.remove('drag-over');
            const memberName = e.dataTransfer.getData('text/plain');
            const fromIdx = parseInt(e.dataTransfer.getData('fromIdx'));
            handleMoveMember(memberName, fromIdx, index);
        };

        const h5 = document.createElement('h5');
        h5.innerHTML = `${index + 1} 조 ${teeTime ? `<span style="font-size: 0.8rem; color: #e67e22; margin-left: 8px;">[${teeTime}]</span>` : ""}`;
        h5.style.margin = '0 0 5px 0';
        h5.style.color = '#577b2d';
        h5.style.borderBottom = '1px solid #eee';
        h5.style.paddingBottom = '5px';
        div.appendChild(h5);

        const ul = document.createElement('ul');
        ul.id = `group-list-${index}`;
        ul.style.listStyle = 'none';
        ul.style.padding = '0';
        ul.style.margin = '0';
        ul.style.minHeight = '100px'; // Empty zone drop support

        copyText += `${index + 1} 조: ${teeTime ? `(${teeTime}) ` : ""}${group.join(', ')} \n`;

        group.forEach(name => {
            const li = document.createElement('li');
            li.className = 'member-item';
            li.draggable = true;
            li.style.display = 'flex';
            li.style.justifyContent = 'space-between';
            li.style.alignItems = 'center';
            li.style.padding = '4px 6px';
            li.style.marginBottom = '2px';
            li.style.borderRadius = '4px';
            li.style.background = '#f9f9f9';
            li.style.border = '1px solid #f0f0f0';

            const nameSpan = document.createElement('span');
            nameSpan.className = 'member-name';
            nameSpan.textContent = name;
            nameSpan.style.fontSize = '1.0rem';
            nameSpan.style.fontWeight = '500';
            li.appendChild(nameSpan);

            // Drag Events (Desktop)
            li.ondragstart = (e) => {
                e.dataTransfer.setData('text/plain', name);
                e.dataTransfer.setData('fromIdx', index);
                setTimeout(() => li.classList.add('dragging'), 0);
            };
            li.ondragend = () => li.classList.remove('dragging');

            // Touch Events (Mobile)
            let touchGhost = null;
            li.ontouchstart = (e) => {
                const touch = e.touches[0];
                li.classList.add('dragging');

                // Create ghost element for touch
                touchGhost = document.createElement('div');
                touchGhost.className = 'member-ghost';
                touchGhost.textContent = name;
                document.body.appendChild(touchGhost);
                updateGhostPos(touch);
            };

            li.ontouchmove = (e) => {
                e.preventDefault(); // Prevent scrolling while dragging
                const touch = e.touches[0];
                updateGhostPos(touch);

                // Highlight target group
                const target = document.elementFromPoint(touch.clientX, touch.clientY);
                const targetGroup = target?.closest('.group-card');

                document.querySelectorAll('.group-card').forEach(g => g.classList.remove('drag-over'));
                if (targetGroup) targetGroup.classList.add('drag-over');
            };

            li.ontouchend = (e) => {
                li.classList.remove('dragging');
                if (touchGhost) {
                    const touch = e.changedTouches[0];
                    const target = document.elementFromPoint(touch.clientX, touch.clientY);
                    const targetGroup = target?.closest('.group-card');

                    if (targetGroup) {
                        const targetIdx = parseInt(targetGroup.id.replace('group-card-', ''));
                        handleMoveMember(name, index, targetIdx);
                    }

                    document.body.removeChild(touchGhost);
                    touchGhost = null;
                }
                document.querySelectorAll('.group-card').forEach(g => g.classList.remove('drag-over'));
            };

            function updateGhostPos(touch) {
                if (touchGhost) {
                    touchGhost.style.left = (touch.clientX + 10) + 'px';
                    touchGhost.style.top = (touch.clientY - 40) + 'px';
                }
            }

            ul.appendChild(li);
        });
        div.appendChild(ul);
        container.appendChild(div);
    });

    // 복사 버튼 기능 연결
    const copyBtn = document.getElementById('copy-groups-btn');
    if (copyBtn) {
        copyBtn.onclick = () => {
            navigator.clipboard.writeText(copyText).then(() => {
                alert("조편성 결과가 클립보드에 복사되었습니다.");
            });
        };
    }

    // 저장 버튼 기능 연결
    const saveBtn = document.getElementById('save-groups-btn');
    if (saveBtn) {
        saveBtn.onclick = saveGroups;
    }
}

// 멤버 이동 통합 처리 함수
function handleMoveMember(memberName, fromIdx, toIdx) {
    if (fromIdx === toIdx) return;

    // 현재 화면 데이터 수집
    const currentGroups = [];
    document.querySelectorAll('#group-assignment-result > .group-card').forEach(groupDiv => {
        const members = [];
        groupDiv.querySelectorAll('ul li .member-name').forEach(span => members.push(span.textContent.trim()));
        currentGroups.push(members);
    });

    // 데이터 이동
    const mIdx = currentGroups[fromIdx].indexOf(memberName);
    if (mIdx > -1) {
        currentGroups[fromIdx].splice(mIdx, 1);
        currentGroups[toIdx].push(memberName);
        renderGroups(currentGroups);
    }
}

/* --- Automatic Award Calculation --- */

async function autoCalculateAwards(groupKey) {
    const { data: rsvps, error } = await supabaseClient
        .from('rsvps')
        .select('*');

    if (error) {
        console.error('Error fetching RSVPs for award calculation:', error);
        return;
    }

    // 해당 날짜의 참석자 중 점수가 입력된 사람만 추출
    const participants = rsvps.filter(d => `${d.month} ${d.date} ` === groupKey && d.status === 'attend' && d.roundscore);

    if (participants.length === 0) {
        alert("점수가 입력된 참석자가 없습니다. 먼저 점수를 입력해주세요.");
        return;
    }

    // 분석을 위한 데이터 구조 생성
    const analyzed = participants.map(p => {
        const stats = getMemberStats(p.name);
        const gross = parseFloat(p.roundscore);

        // 핸디캡 결정 (26년 3월 예외 처리)
        let handicap = 0;
        if (groupKey.includes('3월') && groupKey.includes('26')) {
            handicap = parseFloat(stats.h25) || 0;
        } else {
            handicap = parseFloat(stats.h26) || parseFloat(stats.h25) || 0;
        }

        return {
            original: p, // 원본 객체 참조 유지
            gross,
            handicap,
            net: gross - handicap
        };
    });

    // Award calculation logic same as before...
    const netSorted = [...analyzed].sort((a, b) => a.net - b.net);
    const grossSorted = [...analyzed].sort((a, b) => a.gross - b.gross);
    const grossSortedDesc = [...analyzed].sort((a, b) => b.gross - a.gross);

    const medalistObj = grossSorted[0];
    const winnerObj = netSorted[0];
    const runnerUpObj = netSorted.length > 1 ? netSorted[1] : null;
    const lastOneObj = grossSortedDesc[0];
    const luckyOneObj = grossSortedDesc.length > 1 ? grossSortedDesc[1] : null;

    // Build update objects
    const updates = participants.map(p => {
        let award = '';
        const obj = analyzed.find(a => a.original.id === p.id);
        const rank = netSorted.findIndex(a => a.original.id === p.id) + 1;

        if (p.id === medalistObj.original.id) award += '메달리스트';
        if (p.id === winnerObj.original.id) award += (award ? ', 우승' : '우승');
        if (runnerUpObj && p.id === runnerUpObj.original.id) award += (award ? ', 준우승' : '준우승');
        if (luckyOneObj && p.id === luckyOneObj.original.id) award += (award ? ', 행운상' : '행운상');
        if (p.id === lastOneObj.original.id) award += (award ? ', 꼴찌' : '꼴찌');

        return {
            id: p.id,
            roundaward: `[${rank}위]${award ? ' ' + award : ''} `
        };
    });

    // Update Supabase
    for (const update of updates) {
        await supabaseClient.from('rsvps').update({ roundaward: update.roundaward }).eq('id', update.id);
    }

    alert(`${groupKey} 수상 계산이 완료되었습니다.`);
    loadAdminData(); // 화면 갱신
}

/* --- RSVP Availability Helper --- */
function getRSVPAvailability(monthText) {
    const now = new Date();
    const is2027 = String(monthText).startsWith('27년');
    const monthMatch = String(monthText).match(/(\d+)월/);
    const targetMonth = monthMatch ? parseInt(monthMatch[1]) : parseInt(monthText);
    if (isNaN(targetMonth)) return { status: 'unknown' };

    // 2026년 / 2027년 라운드 기준 로직
    const targetYear = is2027 ? 2027 : 2026;

    // 정기 신청 마감일: 전월 말일 23:59
    const regEnd = new Date(targetYear, targetMonth - 1, 0, 23, 59, 59);

    if (now <= regEnd) {
        return { status: 'regular' };
    } else {
        // 전월 말일 이후에는 대기자 신청
        return { status: 'waiting' };
    }
}

/* --- Bulk Register Executives --- */
const GOLF_SCHEDULE = [
    { month: '3월', date: '3.25' },
    { month: '4월', date: '4.3' },
    { month: '4월', date: '4.22' },
    { month: '5월', date: '5.27' },
    { month: '6월', date: '6.24' },
    { month: '7월', date: '7.22' },
    { month: '8월', date: '8.26' },
    { month: '9월', date: '9.30' },
    { month: '10월', date: '10.11' },
    { month: '10월', date: '10.28' },
    { month: '11월', date: '11.25' },
    { month: '27년 3월', date: '3.17' },
    { month: '27년 4월', date: '4.21' },
    { month: '27년 5월', date: '5.19' },
    { month: '27년 6월', date: '6.16' },
    { month: '27년 8월', date: '8.18' },
    { month: '27년 9월', date: '9.22' },
    { month: '27년 10월', date: '10.20' },
    { month: '27년 11월', date: '11.17' }
];

/* --- Tee Time Definitions for Group Assignment --- */
const GOLF_TEE_TIMES = {
    "3월|3.25": [
        "데이비드 13:22", "에벤에셀 13:22", "데이비드 13:30", "에벤에셀 13:30", "데이비드 13:37"
    ],
    "4월|4.22": [
        "솔로몬 13:22", "데이비드 13:22", "솔로몬 13:30", "데이비드 13:30", "솔로몬 13:37"
    ],
    "5월|5.27": [
        "에벤에셀 13:00", "에벤에셀 13:07", "에벤에셀 13:15", "에벤에셀 13:22", "솔로몬 13:22",
        "에벤에셀 13:30", "솔로몬 13:30", "에벤에셀 13:37", "솔로몬 13:37", "솔로몬 13:45"
    ],
    "6월|6.24": [
        "에벤에셀 13:22", "에벤에셀 13:30", "에벤에셀 13:37"
    ],
    "7월|7.22": [
        "크리크 14:25", "크리크 14:32"
    ],
    "8월|8.26": [
        "데이비드 13:22", "에벤에셀 13:22", "데이비드 13:30", "에벤에셀 13:30"
    ],
    "9월|9.30": [
        "데이비드 13:22", "데이비드 13:30", "솔로몬 13:30", "데이비드 13:37", "솔로몬 13:37"
    ],
    "10월|10.11": [
        "마운틴 08:09", "레이크 08:09", "마운틴 08:16", "레이크 08:16"
    ],
    "10월|10.28": [
        "데이비드 12:30", "에벤에셀 12:30", "데이비드 12:37", "에벤에셀 12:37", "데이비드 12:45"
    ],
    "11월|11.25": [
        "데이비드 12:07", "솔로몬 12:07", "데이비드 12:15", "솔로몬 12:15", "솔로몬 12:22"
    ]
};

async function bulkRegisterExecutives() {
    const { data: members, error: memberError } = await supabaseClient
        .from('members')
        .select('name')
        .eq('type', 'executive');

    if (memberError) return;
    const executives = members;

    if (executives.length === 0) {
        alert("등록된 임원진이 없습니다. 먼저 임원을 등록해주세요.");
        return;
    }

    const { data: existingRSVPs, error: rsvpError } = await supabaseClient.from('rsvps').select('name, month, date');
    if (rsvpError) return;

    let addCount = 0;
    const newRSVPs = [];

    GOLF_SCHEDULE.forEach(round => {
        executives.forEach(exec => {
            const isExists = existingRSVPs.some(r => r.name === exec.name && r.month === round.month && r.date === round.date);

            if (!isExists) {
                newRSVPs.push({
                    name: exec.name,
                    phone: '',
                    status: 'attend',
                    sponsor: '',
                    month: round.month,
                    date: round.date,
                    iswaiting: false
                });
                addCount++;
            }
        });
    });

    if (addCount > 0) {
        const { error: insertError } = await supabaseClient.from('rsvps').insert(newRSVPs);
        if (insertError) {
            alert("일괄 등록 실패: " + insertError.message);
        } else {
            alert(`총 ${addCount}건의 임원진 참석 신청이 완료되었습니다.`);
            loadAdminData();
            renderPublicRSVPs();
        }
    } else {
        alert("이미 모든 임원진이 등록되어 있습니다.");
    }
}

/* --- Data Backup & Restore --- */
function exportData() {
    const data = {
        rsvps: JSON.parse(localStorage.getItem('snu_golf_rsvps') || '[]'),
        members: JSON.parse(localStorage.getItem('snu_golf_members') || '[]')
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const timestamp = new Date().toISOString().split('T')[0];

    a.href = url;
    a.download = `snu_golf_backup_${timestamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function importData(event) {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function (e) {
        try {
            const data = JSON.parse(e.target.result);
            if (data.rsvps) localStorage.setItem('snu_golf_rsvps', JSON.stringify(data.rsvps));
            if (data.members) localStorage.setItem('snu_golf_members', JSON.stringify(data.members));

            alert('데이터가 성공적으로 복원되었습니다. 페이지를 새로고침합니다.');
            location.reload();
        } catch (err) {
            alert('데이터 복원 중 오류가 발생했습니다. 올바른 백업 파일인지 확인해주세요.');
        }
    };
    reader.readAsText(file);
}
/* --- Attendance Management --- */
async function deleteRSVP(id) {
    if (!confirm("정말 이 신청 내역을 삭제하시겠습니까? (불참 처리와 동일)")) return;

    const { error } = await supabaseClient
        .from('rsvps')
        .delete()
        .eq('id', id);

    if (error) {
        console.error('Error deleting RSVP:', error);
        alert('삭제 실패');
        return;
    }

    loadAdminData();
    renderPublicRSVPs();
}
/**
 * 모든 RSVP 데이터를 분석하여 스폰서 정보를 집계하고 명예의 전당 섹션에 렌더링합니다.
 */
async function renderSponsorHall(prefetchedData = null) {
    const container = document.getElementById('sponsor-hall-container');
    if (!container) return;

    try {
        // 1. Supabase에서 스폰서 데이터 및 특별회원(교수님) 목록 가져오기
        const [{ data: specialMembers }] = await Promise.all([
            supabaseClient.from('members').select('name').eq('type', 'special')
        ]);
        const specialMemberSet = new Set((specialMembers || []).map(m => (m.name || '').trim()));

        let rsvps = prefetchedData;
        if (!rsvps) {
            const { data, error } = await supabaseClient
                .from('rsvps')
                .select('name, month, date, sponsor, status')
                .not('sponsor', 'is', null)
                .not('sponsor', 'eq', '');
            if (error) throw error;
            rsvps = data;
        } else {
            rsvps = rsvps.filter(r => (r.sponsor || '').trim() !== '');
        }

        // 2. 직책 및 영문 표기 매핑 사전
        const getSponsorTitle = (name) => {
            const trimmed = (name || '').trim();
            if (trimmed === '골프회' || trimmed === '원우회') return '';
            if (trimmed === '김대욱') return '회장님';
            if (trimmed === '정민호') return '부회장님';
            if (trimmed === '박철호') return '부회장님';
            if (trimmed === '전은미' || trimmed === '심민선') return '총무님';
            if (trimmed === '정대규') return '원우님';
            if (trimmed === '현성호') return '원우회장님';
            if (trimmed === '김종세') return '수석부회장님';
            if (trimmed === '조중규') return '사무총장님';
            if (trimmed === '박청산') return '사무부총장님';
            if (trimmed === '남서우') return '총무이사님';
            if (trimmed === '이진우') return '총무이사님';
            if (trimmed === '정진우') return '(비선실세)';
            if (trimmed === '곽노준' || trimmed === '이교구' || specialMemberSet.has(trimmed)) return '교수님';
            return '원우님';
        };

        const displayNameMap = {
            "김인숙": "Sarah Kim"
        };

        // 3. 월별 데이터 그룹화
        const monthlySponsors = {};
        
        rsvps.forEach(r => {
            const m = r.month.trim();
            if (!monthlySponsors[m]) monthlySponsors[m] = [];
            
            const rawName = (r.name || '').trim();
            const displayName = displayNameMap[rawName] || rawName;
            const title = getSponsorTitle(rawName);
            const formattedItem = `${displayName}${title ? ' ' + title : ''} : ${r.sponsor}`;
            
            monthlySponsors[m].push({
                date: r.date.trim(),
                text: formattedItem,
                isAbsent: r.status === 'absent'
            });
        });

        // 4. 월별 카드 조립 (연도별 분리 지원)
        const headingEl = document.getElementById('sponsor-hall-heading');
        if (headingEl) {
            headingEl.textContent = `🏅 ${CURRENT_SPONSOR_YEAR}년 명예의 스폰서`;
        }
        const sponsorHistory = [];
        const monthsInOrder = CURRENT_SPONSOR_YEAR === '2027'
            ? ["27년 11월", "27년 10월", "27년 9월", "27년 8월", "27년 6월", "27년 5월", "27년 4월", "27년 3월"]
            : ["11월", "10월", "9월", "8월", "6월", "5월", "4월", "3월"];

        monthsInOrder.forEach(m => {
            const items = monthlySponsors[m] || [];
            const list = [];

            if (m === "5월") {
                // 5월에만 존재했던 특별 협찬 항목 (원우회)
                list.push("원우회 : 600만원");
                items.sort((a, b) => {
                    if (a.text.includes('현성호')) return -1;
                    if (b.text.includes('현성호')) return 1;
                    return 0;
                });
                items.forEach(i => list.push(i.text));
            } else if (m === "4월") {
                // 4월은 날짜별(4.3 vs 4.22)로 나누어서 구분선과 함께 조립
                const r3 = items.filter(i => i.date === '4.3');
                const r22 = items.filter(i => i.date === '4.22');

                if (r3.length > 0) {
                    list.push("4월 3일");
                    r3.forEach(i => list.push(i.text));
                }
                if (r22.length > 0) {
                    list.push("4월 22일");
                    r22.forEach(i => list.push(i.text));
                }
            } else if (m === "11월") {
                const novOrder = ['현성호', '김종세', '김대욱', '박철호', '정민호', '박청산', '정진우', '정대규', '전은미', '이문형', '정지환', '신수희', '이영규', '신소우', '조호진', '골프회'];
                items.sort((a, b) => {
                    const getIdx = (txt) => {
                        const idx = novOrder.findIndex(name => txt.startsWith(name));
                        return idx === -1 ? 999 : idx;
                    };
                    return getIdx(a.text) - getIdx(b.text);
                });
                items.forEach(i => list.push(i.text));
            } else {
                // 일반 월 (10월, 9월, 8월, 6월, 3월)
                items.sort((a, b) => {
                    const getRank = (txt) => {
                        if (txt.startsWith('골프회') || txt.startsWith('원우회')) return 0;
                        if (txt.includes('부회장님')) return 2;
                        if (txt.includes('회장님')) return 1;
                        if (txt.includes('총무님')) return 3;
                        if (txt.includes('사무부총장님')) return 4;
                        if (txt.includes('대표님')) return 5;
                        return 6;
                    };
                    return getRank(a.text) - getRank(b.text);
                });
                items.forEach(i => list.push(i.text));
            }

            if (list.length > 0) {
                sponsorHistory.push({
                    title: `${m} 스폰서`,
                    list: list
                });
            }
        });

        container.innerHTML = '';

        if (sponsorHistory.length === 0) {
            container.innerHTML = `<div style="grid-column: 1/-1; text-align:center; padding: 40px; color:#888;">${CURRENT_SPONSOR_YEAR}년 등록된 스폰서 내역이 아직 없습니다.</div>`;
            return;
        }

        sponsorHistory.forEach(data => {
            const card = document.createElement('div');
            card.className = 'sponsor-card fade-in-up';
            card.style.background = '#fff';
            card.style.padding = '25px';
            card.style.borderRadius = '15px';
            card.style.border = '1px solid #e0c58a';
            card.style.boxShadow = '0 4px 15px rgba(197, 160, 89, 0.1)';
            card.style.display = 'flex';
            card.style.flexDirection = 'column';
            card.style.alignItems = 'flex-start';

            let innerGridStyle = 'width: 100%;';
            if (data.title === "5월 스폰서" || data.title === "11월 스폰서") {
                card.style.gridColumn = "1 / -1";
                innerGridStyle = 'width: 100%; display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 0 40px;';
            }

            let listHtml = data.list.map(item => {
                const parts = item.split(':').map(p => p.trim());
                if(parts.length >= 2) {
                    const name = parts[0];
                    const val = parts.slice(1).join(':').trim();
                    const isSecret = name.includes('기부천사');
                    const nameStyle = isSecret ? 'color: #fff; user-select: none;' : 'color: #444; font-weight: 500; white-space: nowrap; flex-shrink: 0; padding-right: 15px;';
                    const valStyle = isSecret ? 'color: #fff; user-select: none;' : 'color: #577b2d; font-weight: bold; text-align: right; line-height: 1.4;';
                    const borderStyle = isSecret ? 'border-bottom: 1px dashed #fff;' : 'border-bottom: 1px dashed #f0f0f0;';

                    let formattedVal = val;
                    if (val.includes('고급화장품 5세트')) {
                        formattedVal = val.replace(', 고급화장품 5세트', '<br>고급화장품 5세트');
                    }

                    return `<div style="display: flex; justify-content: space-between; align-items: flex-start; width: 100%; ${borderStyle} padding: 8px 0;">
                                <span style="${nameStyle}">${name}</span>
                                <span style="${valStyle}">${formattedVal}</span>
                            </div>`;
                }
                if (item.includes('월') && item.includes('일')) {
                    return `<div style="margin-top: 15px; margin-bottom: 8px; font-weight: bold; color: #1e3a2b; border-left: 3px solid #c5a059; padding-left: 10px; background: #fffdf8; padding-top: 5px; padding-bottom: 5px;">${item}</div>`;
                }
                return `<div style="margin-bottom: 8px; font-size: 1.05rem; color: #333;">${item}</div>`;
            }).join('');

            card.innerHTML = `
                <h3 style="margin-top: 0; color: #c5a059; border-bottom: 2px solid #f0f0f0; padding-bottom: 15px; margin-bottom: 15px; display: flex; justify-content: space-between; align-items: baseline; width: 100%;">
                    ${data.title}
                    <span style="font-size: 0.7rem; color: #ccc; font-weight: normal;">v6.34</span>
                </h3>
                <div style="${innerGridStyle}">
                    ${listHtml}
                </div>
            `;
            container.appendChild(card);
        });
    } catch (err) {
        console.error('Error rendering sponsor hall:', err);
        container.innerHTML = '<div style="grid-column: 1/-1; text-align:center; padding: 40px; color:red;">내역을 불러오는 중 오류가 발생했습니다.</div>';
    }
}

/**
 * 모든 RSVP 데이터를 분석하여 수상 정보를 집계하고 명예의 전당 섹션에 렌더링합니다.
 */
async function renderAwardsHall(prefetchedData = null) {
    const container = document.getElementById('awards-hall-container');
    if (!container) return;

    try {
        // 1. Prefetched 데이터가 없으면 Supabase에서 직접 가져옴
        let rsvps = prefetchedData;
        if (!rsvps) {
            const { data, error } = await supabaseClient
                .from('rsvps')
                .select('*');
            if (error) throw error;
            rsvps = data;
        }

        // 2. 수상 내역이 있는 데이터만 필터링 (선택된 연도 기준)
        const awardRsvps = rsvps.filter(r => {
            if ((r.roundaward || '').trim() === '') return false;
            const is2027 = (r.month || '').trim().startsWith('27년');
            return CURRENT_AWARD_YEAR === '2027' ? is2027 : !is2027;
        });

        // 3. 월/일 기준으로 라운드 그룹화
        const rounds = {};
        awardRsvps.forEach(r => {
            const key = `${r.month.trim()}|${r.date.trim()}`;
            if (!rounds[key]) rounds[key] = [];
            rounds[key].push(r);
        });

        // 2026년 조회 시 10월 정기 라운드(10.28) 및 11월 납회식(11.25) 시상 칸이 항상 표시되도록 초기화
        if (CURRENT_AWARD_YEAR === '2026') {
            if (!rounds["10월|10.28"]) rounds["10월|10.28"] = [];
            if (!rounds["11월|11.25"]) rounds["11월|11.25"] = [];
        }

        // 4. 라운드 날짜별 정렬 (최신 라운드가 맨 위로 오도록 내림차순 정렬)
        const sortedRoundKeys = Object.keys(rounds).sort((a, b) => {
            const parseK = (k) => {
                const parts = k.split('|');
                const yr = parts[0].startsWith('27년') ? 2027 : 2026;
                const mm = parts[0].match(/(\d+)월/);
                const dd = parts[1].match(/\.(\d+)/);
                if (mm && dd) {
                    return new Date(yr, parseInt(mm[1]) - 1, parseInt(dd[1]));
                }
                return new Date(0);
            };
            return parseK(b) - parseK(a);
        });

        // 5. 수상 상세 보정 딕셔너리
        const awardDetails = {
            // 3월
            "3월|3.25|박철호|메달리스트": "81",
            "3월|3.25|박청산|신페리오 우승": "84/HD12/72",
            "3월|3.25|남서우|롱기스트": "250m",
            "3월|3.25|조중규|니어리스트": "1.5m",
            "3월|3.25|이성원|다버디": "1",
            "3월|3.25|정지환|다파": "8",
            "3월|3.25|김도열|다보기": "12",
            // 4월 3일
            "4월|4.3|최정훈|메달리스트": "73",
            "4월|4.3|김대욱|신페리오 우승": "87",
            "4월|4.3|정민호|롱기스트": "275m",
            "4월|4.3|김도열|니어리스트": "1m",
            // 4월 22일
            "4월|4.22|남서우|메달리스트": "77",
            "4월|4.22|곽노준|신페리오 우승": "80/7.2/72.8",
            "4월|4.22|남서우|니어리스트": "1.2",
            "4월|4.22|박철호|다버디": "2",
            "4월|4.22|이성원|다파": "12",
            "4월|4.22|이영규|다보기": "13",
            "4월|4.22|전은미|다따블": "9",
            "4월|4.22|전은미|다더블": "9",
            // 5월
            "5월|5.27|박철호|메달리스트": "76",
            "5월|5.27|남서우|신페리오 우승": "76",
            // 6월
            "6월|6.24|박청산|메달리스트": "82",
            "6월|6.24|김대욱|신페리오 우승": "84",
            "6월|6.24|정지환|롱기스트": "212 (박청산 230)",
            "6월|6.24|전은미|니어리스트": "1.6",
            "6월|6.24|이문형|다파": "9",
            "6월|6.24|신소우|다보기": "9",
            "6월|6.24|정민호|다따블": "9"
        };

        const getAwardDisplayPriority = (award) => {
            const a = (award || '').replace(/\s+/g, '');

            // 0. 개근상 / 연간 우승 / 준우승
            if (a.includes('개근')) return 0.1;
            if (a === '우승') return 0.2;
            if (a === '준우승') return 0.3;
            
            // 1. 메달리스트 (1위 / 2위 / 3위)
            if (a.includes('메달')) {
                if (a.includes('2위') || a.includes('2등')) return 2;
                if (a.includes('3위') || a.includes('3등')) return 3;
                return 1; // 1위 / 기본 메달리스트
            }
            
            // 2. 신페리오 (우승 / 준우승 / 2등 / 3등)
            if (a.includes('신페리오') || a.includes('준우승')) {
                if (a.includes('2등') || a.includes('2위') || a.includes('준우승')) return 4.2;
                if (a.includes('3등') || a.includes('3위')) return 4.3;
                return 4; // 신페리오 우승
            }
            
            // 3. 롱기스트
            if (a.includes('롱기스트') || a.includes('롱기')) return 5;
            
            // 4. 니어리스트 (1위 / 2위)
            if (a.includes('니어리스트') || a.includes('니어')) {
                if (a.includes('2위') || a.includes('2등')) return 6.2;
                return 6;
            }
            
            // 5. 다버디
            if (a.includes('다버디')) return 7;
            
            // 6. 다파
            if (a.includes('다파')) return 8;
            
            // 7. 다보기
            if (a.includes('다보기')) return 9;
            
            // 8. 다따블 / 다떠블
            if (a.includes('다더블') || a.includes('다따블') || a.includes('다떠블')) return 10;

            // 9. 특별 시상 (패셔니스트, 베스트 포토제닉, 노력상, 행운상 등)
            if (a.includes('패셔니스트') || a.includes('패션퀸') || a.includes('패션')) return 11;
            if (a.includes('포토제닉') || a.includes('포토')) return 12;
            if (a.includes('노력상') || a.includes('노력')) return 13;
            if (a.includes('행운상') || a.includes('행운')) return 14;
            
            // 10. 그 외 상 (고생상, 똑바로, 발전상, 참가상 등)
            if (a.includes('공로상') || a.includes('공로')) return 16;
            return 15;
        };

        const getRoundTitle = (month, date) => {
            const m = month.trim();
            const d = date.trim();
            if (m.startsWith("27년")) {
                const cleanM = m.replace("27년", "").trim();
                if (cleanM === "5월") return "2027년 5월 원우회장배 골프대회 수상";
                if (cleanM === "11월") return "2027년 11월 골프회장배 골프대회 겸 납회식 수상";
                return `2027년 ${cleanM} 정기 라운드 수상`;
            }
            if (m === "5월") return "2026년 5월 원우회장(현성호) 배 골프대회 수상";
            if (m === "11월") return "2026년 11월 골프회장(김대욱) 배 골프대회 및 납회식 수상";
            if (m === "10월" && (d === "10.11" || d === "11")) {
                return "2026년 10월 주말 라운드 수상";
            }
            if (d.includes('.')) {
                const parts = d.split('.');
                if (parts.length === 2) {
                    const day = parts[1];
                    if (m === "4월" && day === "3") {
                        return "2026년 4월 3일 회장단 라운드 수상";
                    }
                    if (m === "10월" && day === "11") {
                        return "2026년 10월 주말 라운드 수상";
                    }
                }
            }
            return `2026년 ${m} 정기 라운드 수상`;
        };

        // 예정된 라운드 기본 시상 항목 템플릿
        const defaultAwardTemplates = {
            "10월|10.28": [
                "메달리스트", "신페리오 우승", "롱기스트", "니어리스트", "다버디", "다파", "다보기"
            ],
            "11월|11.25": [
                "개근상", "우승", "준우승", "메달리스트", "메달리스트 2위", "신페리오 우승", "신페리오 준우승", "롱기스트", "니어리스트", "다버디", "다파", "다보기", "다떠블", "패셔니스트", "베스트 포토제닉", "노력상", "행운상"
            ]
        };

        container.innerHTML = '';

        if (sortedRoundKeys.length === 0) {
            container.innerHTML = `<div style="grid-column: 1/-1; text-align:center; padding: 40px; color:#888; background:#fff; border-radius:15px; border:1px dashed #e0c58a;">${CURRENT_AWARD_YEAR}년 수상 내역이 아직 없습니다.</div>`;
            return;
        }

        // 6. 각 라운드별로 동적 카드 생성 및 추가
        sortedRoundKeys.forEach(key => {
            const parts = key.split('|');
            const month = parts[0];
            const date = parts[1];
            const roundRsvps = rounds[key];

            const roundTitle = getRoundTitle(month, date);

            const listItems = [];
            const perfectAttendanceNames = [];
            const groupedMultiWinners = {}; // 다버디, 참가상 등 동일 상 다수 수상자 병합용

            // 수상 문자열(예: "신페리오 우승(90/15.6/74.4)", "롱기스트 230", "다버디 1")을 상 이름과 상세 수치로 자동 분리
            const parseAwardText = (rawAward, roundScore, month, date, memberName) => {
                let text = rawAward.trim();
                let extractedDetail = '';

                // 1) "4월 신페리오우승" 처럼 앞에 월이 붙은 경우 제거
                text = text.replace(/^\d+월\s*/, '');

                // 2) 괄호 안의 수치 추출 (단, '임원 제외', '실4등', '뒤 4등' 등 설명성 텍스트는 상 이름에 유지하거나 별도 처리)
                const parenMatch = text.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
                if (parenMatch) {
                    const baseCandidate = parenMatch[1].trim();
                    const insideParen = parenMatch[2].trim();
                    // 숫자나 슬래시(/), m 등이 포함된 기록 데이터인 경우 상세 수치로 분리
                    if (/^[0-9./mM\s+-]+$/.test(insideParen)) {
                        text = baseCandidate;
                        extractedDetail = insideParen;
                    }
                }

                // 3) 공백 뒤 수치 추출 (예: "롱기스트 230", "다보기 11", "니어리스트 5m", "신페리오 우승 84/12/72", "롱기스트 210m(5)")
                if (!extractedDetail) {
                    const spaceNumMatch = text.match(/^(우승|준우승|메달리스트|신페리오\s*우승|신페리오\s*준우승|신페리오\s*[23]등|신페리오\s*[23]위|롱기스트|니어리스트|다\s*버디|다\s*파|다\s*보기|다\s*따블|다\s*떠블|다\s*더블)\s+([-0-9./mM()\s]+)$/);
                    if (spaceNumMatch) {
                        text = spaceNumMatch[1].trim();
                        extractedDetail = spaceNumMatch[2].trim();
                    }
                }

                // 4) 상 이름 표준화 (띄어쓰기 보정)
                text = text
                    .replace(/^신페리오우승$/, '신페리오 우승')
                    .replace(/^신페리오준우승$/, '신페리오 준우승')
                    .replace(/^다\s+버디$/, '다버디')
                    .replace(/^다\s+파$/, '다파')
                    .replace(/^다\s+보기$/, '다보기')
                    .replace(/^다\s+따블$/, '다따블')
                    .replace(/^다\s+더블$/, '다더블')
                    .replace(/^메달$/, '메달리스트');

                // 5) awardDetails 사전 우선 확인 후, 없으면 추출된 상세값 또는 라운드 스코어 사용
                const lookupKey = `${month}|${date}|${memberName}|${text}`;
                const rawLookupKey = `${month}|${date}|${memberName}|${rawAward.trim()}`;
                let finalDetail = '';

                if (awardDetails[lookupKey]) {
                    finalDetail = awardDetails[lookupKey];
                } else if (awardDetails[rawLookupKey]) {
                    finalDetail = awardDetails[rawLookupKey];
                } else if (extractedDetail) {
                    finalDetail = extractedDetail;
                } else if (text.includes('메달') || text.includes('신페리오')) {
                    finalDetail = roundScore ? `${roundScore}` : '';
                }

                return { cleanAward: text, detail: finalDetail };
            };

            roundRsvps.forEach(r => {
                const awards = r.roundaward.split(',').map(a => a.trim());
                awards.forEach(rawAward => {
                    if (!rawAward) return;

                    if (rawAward === '개근상') {
                        perfectAttendanceNames.push(r.name.trim());
                        return;
                    }

                    const memberName = r.name.trim();
                    const { cleanAward, detail } = parseAwardText(rawAward, r.roundscore, month, date, memberName);

                    // 다버디, 참가상 등 동일 항목 공동 수상자는 한 줄에 묶어서 표시 ("정민호 (1), 김도열 (1)" / "김도균, 조중규")
                    if (cleanAward === '다버디' || cleanAward === '참가상' || cleanAward === '노력상') {
                        if (!groupedMultiWinners[cleanAward]) groupedMultiWinners[cleanAward] = [];
                        groupedMultiWinners[cleanAward].push({
                            name: memberName,
                            detail: detail
                        });
                        return;
                    }

                    listItems.push({
                        name: memberName,
                        award: cleanAward,
                        detail: detail
                    });
                });
            });

            // 공동 수상자(다버디, 참가상) 병합 항목 추가
            Object.keys(groupedMultiWinners).forEach(awardKey => {
                const winners = groupedMultiWinners[awardKey];
                // 정민호 우선, 김도균 우선 등 자연스러운 정렬
                if (awardKey === '다버디') {
                    winners.sort((a, b) => (a.name === '정민호' ? -1 : b.name === '정민호' ? 1 : 0));
                } else if (awardKey === '참가상') {
                    winners.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
                } else if (awardKey === '노력상') {
                    const effortOrder = ['박지선', '이진우', '김연우'];
                    winners.sort((a, b) => {
                        const iA = effortOrder.indexOf(a.name);
                        const iB = effortOrder.indexOf(b.name);
                        return (iA === -1 ? 999 : iA) - (iB === -1 ? 999 : iB);
                    });
                }
                listItems.push({
                    isMulti: true,
                    award: awardKey,
                    winners: winners,
                    name: winners.map(w => w.name).join(', '),
                    detail: ''
                });
            });

            if (perfectAttendanceNames.length > 0) {
                const preferredOrder = ['현성호', '김대욱', '박철호', '박청산', '전은미'];
                perfectAttendanceNames.sort((a, b) => {
                    const idxA = preferredOrder.indexOf(a);
                    const idxB = preferredOrder.indexOf(b);
                    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
                    if (idxA !== -1) return -1;
                    if (idxB !== -1) return 1;
                    return a.localeCompare(b, 'ko');
                });
                listItems.push({
                    name: perfectAttendanceNames.join(', '),
                    award: '개근상',
                    detail: ''
                });
            }

            // 아직 수상자가 전혀 없는 예정 라운드(예: 11월 납회식 나머지 항목)만 빈칸 템플릿 표시
            if (defaultAwardTemplates[key] && key === "11월|11.25") {
                const existingAwards = new Set(listItems.map(i => i.award.replace(/\s*:\s*$/, '').trim()));
                defaultAwardTemplates[key].forEach(awardName => {
                    if (!existingAwards.has(awardName)) {
                        listItems.push({
                            name: '',
                            award: awardName,
                            detail: '',
                            isEmptyTemplate: true
                        });
                    }
                });
            }

            // 정렬: 상 우선순위 기준 + 동일 상(롱기스트, 다보기 등) 내 정렬
            const octLongestOrder = ['이재욱', '곽노준', '이교구', '전은미'];
            const octBogeyOrder = ['심민선', '박철호', '이문형'];
            listItems.sort((a, b) => {
                const pA = getAwardDisplayPriority(a.award);
                const pB = getAwardDisplayPriority(b.award);
                if (pA !== pB) return pA - pB;

                if (a.award === '롱기스트' && b.award === '롱기스트') {
                    const idxA = octLongestOrder.indexOf(a.name);
                    const idxB = octLongestOrder.indexOf(b.name);
                    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
                    return (parseFloat(b.detail) || 0) - (parseFloat(a.detail) || 0);
                }
                if (a.award === '다보기' && b.award === '다보기') {
                    const idxA = octBogeyOrder.indexOf(a.name);
                    const idxB = octBogeyOrder.indexOf(b.name);
                    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
                }
                return 0;
            });

            const card = document.createElement('div');
            card.className = 'honor-card fade-in-up';
            card.style.background = '#fff';
            card.style.padding = '25px';
            card.style.borderRadius = '15px';
            card.style.border = '1px solid #e0c58a';
            card.style.boxShadow = '0 4px 15px rgba(197, 160, 89, 0.1)';
            card.style.marginTop = '0px';

            let listHtml = listItems.map(item => {
                const awardLabel = item.award.endsWith(':') ? item.award : `${item.award} :`;
                let rightHtml = '';

                if (item.isMulti && item.winners) {
                    rightHtml = item.winners.map(w => {
                        const dText = w.detail ? ` <span style="font-size: 0.8rem; color: #999;">(${w.detail})</span>` : '';
                        return `<strong style="color: #333;">${w.name}</strong>${dText}`;
                    }).join(', ');
                } else {
                    const detailText = item.detail ? ` <span style="font-size: 0.8rem; color: #999;">(${item.detail})</span>` : '';
                    rightHtml = `<strong style="color: #333;">${item.name}</strong>${detailText}`;
                }

                const isWide = item.award === '개근상' && item.name.includes(',');
                const rowStyle = isWide
                    ? 'grid-column: 1 / -1; display: flex; justify-content: space-between; border-bottom: 1px dashed #f0f0f0; padding-bottom: 4px; gap: 10px;'
                    : 'display: flex; justify-content: space-between; border-bottom: 1px dashed #f0f0f0; padding-bottom: 4px; gap: 10px; white-space: nowrap;';
                return `
                    <div style="${rowStyle}">
                        <span style="color: #666; flex-shrink: 0;">${awardLabel}</span>
                        <span style="text-align: right;">${rightHtml}</span>
                    </div>
                `;
            }).join('');

            card.innerHTML = `
                <div style="font-size: 0.9rem; color: #c5a059; font-weight: bold; margin-bottom: 12px; border-bottom: 1px solid #f0e6d2; padding-bottom: 8px;">
                    ${roundTitle}
                </div>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px 20px; font-size: 0.95rem;">
                    ${listHtml}
                </div>
            `;

            container.appendChild(card);
        });

    } catch (err) {
        console.error('Error rendering awards hall:', err);
        container.innerHTML = '<div style="text-align:center; padding: 40px; color:red;">수상 내역을 불러오는 중 오류가 발생했습니다.</div>';
    }
}

/**
 * 화면 하단에 일시적인 알림 메시지를 표시합니다.
 */
function showToast(message, duration = 3000) {
    // 기존 토스트 제거
    const oldToast = document.querySelector('.toast');
    if (oldToast) oldToast.remove();

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerText = message;
    document.body.appendChild(toast);

    // 강비 동기화 후 클래스 추가
    setTimeout(() => {
        toast.classList.add('show');
    }, 10);

    // duration 후 제거
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => {
            if (toast.parentNode) toast.parentNode.removeChild(toast);
        }, 300);
    }, duration);
}

window.renderSponsorHall = renderSponsorHall;
window.renderAwardsHall = renderAwardsHall;
window.showToast = showToast;


function updateYearButtonStyles(prefix, activeYear, activeColor) {
    ['2026', '2027'].forEach(yr => {
        const btn = document.getElementById(`${prefix}-${yr}`);
        if (btn) {
            if (yr === activeYear) {
                btn.style.background = activeColor;
                btn.style.color = '#fff';
            } else {
                btn.style.background = '#fff';
                btn.style.color = activeColor;
            }
        }
    });
}

function switchRsvpYear(year) {
    CURRENT_RSVP_YEAR = year;
    updateYearButtonStyles('rsvp-year-btn', year, '#1e3a2b');
    renderPublicRSVPs();
}

function switchSponsorYear(year) {
    CURRENT_SPONSOR_YEAR = year;
    updateYearButtonStyles('sponsor-year-btn', year, '#c5a059');
    renderSponsorHall(G_CACHED_RSVPS);
}

function switchAwardYear(year) {
    CURRENT_AWARD_YEAR = year;
    updateYearButtonStyles('award-year-btn', year, '#1e3a2b');
    renderAwardsHall(G_CACHED_RSVPS);
}

function switchAdminRsvpYear(year) {
    CURRENT_ADMIN_RSVP_YEAR = year;
    updateYearButtonStyles('admin-rsvp-year-btn', year, '#1e3a2b');
    loadAdminData();
}

window.switchRsvpYear = switchRsvpYear;
window.switchSponsorYear = switchSponsorYear;
window.switchAwardYear = switchAwardYear;
window.switchAdminRsvpYear = switchAdminRsvpYear;


function switchScheduleYear(year) {
    updateYearButtonStyles('schedule-year-btn', year, '#1e3a2b');
    const grid2026 = document.getElementById('schedule-grid-2026');
    const grid2027 = document.getElementById('schedule-grid-2027');
    const heading = document.getElementById('schedule-section-heading');
    const desc = document.getElementById('schedule-section-desc');
    if (year === '2027') {
        if (grid2027) grid2027.style.display = 'grid';
        if (grid2026) grid2026.style.display = 'none';
        if (heading) heading.textContent = '2027년 연간 일정';
        if (desc) desc.textContent = '2027년 정기 라운드는 매월 세번째 수요일에 진행됩니다. (일정을 클릭하여 참석 신청이 가능합니다)';
    } else {
        if (grid2027) grid2027.style.display = 'none';
        if (grid2026) grid2026.style.display = 'grid';
        if (heading) heading.textContent = '2026년 연간 일정';
        if (desc) desc.textContent = '2026년 정기 라운드 일정 기록입니다.';
    }
}
window.switchScheduleYear = switchScheduleYear;
