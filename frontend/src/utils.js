export const money = (n) =>
  "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

const QUEUE_KEY = "offline_sync_queue_v1";

export function getOfflineQueue() {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveOfflineQueue(q) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
  window.dispatchEvent(new CustomEvent("offline-queue-updated", { detail: q.length }));
}

export async function syncOfflineQueue() {
  const queue = getOfflineQueue();
  if (!queue.length || !navigator.onLine) return { synced: 0, remaining: queue.length };

  const remaining = [];
  let synced = 0;
  for (let i = 0; i < queue.length; i += 1) {
    const item = queue[i];
    try {
      const res = await fetch(item.url, {
        method: item.method,
        headers: { "Content-Type": "application/json" },
        body: item.body,
      });
      if (res.ok || res.status < 500) {
        synced += 1;
      } else {
        remaining.push(...queue.slice(i));
        break;
      }
    } catch {
      remaining.push(...queue.slice(i));
      break;
    }
  }
  saveOfflineQueue(remaining);
  return { synced, remaining: remaining.length };
}

export async function apiFetch(url, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const isWrite = method !== "GET" && !url.startsWith("/api/auth/");

  if (isWrite && !navigator.onLine) {
    const q = getOfflineQueue();
    q.push({ id: Date.now() + Math.random(), url, method, body: options.body || null });
    saveOfflineQueue(q);
    return { ok: true, offlineQueued: true };
  }

  try {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    });
    const text = await res.text().catch(() => "");
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = {};
    }
    if (!res.ok) {
      const fallback = text && text.length < 200 ? text.trim() : `Request failed (HTTP ${res.status})`;
      const err = new Error(data.error || fallback);
      err.status = res.status;
      throw err;
    }
    return data;
  } catch (err) {
    if (isWrite && err instanceof TypeError) {
      const q = getOfflineQueue();
      q.push({ id: Date.now() + Math.random(), url, method, body: options.body || null });
      saveOfflineQueue(q);
      return { ok: true, offlineQueued: true };
    }
    throw err;
  }
}

export const I18N = {
  en: {
    brand: "Gud Bhatti Ledger",
    sub: "Factory & Labour Operations",
    nav: { overview: "Overview", labour: "Labour", bhatti: "Gud Bhatti", accounts: "Expenses & Buyers", settings: "Settings" },
    loginTitle: "Admin Sign In",
    loginSub: "Enter your administrator credentials to access the ledger.",
    signIn: "Sign In",
    logout: "Logout",
    p: "P", h: "H", a: "A",
    daysMap: { Mon: "Mon", Tue: "Tue", Wed: "Wed", Thu: "Thu", Fri: "Fri", Sat: "Sat", Sun: "Sun" },
    overview: {
      todayCane: "Today Cane Crushed",
      todayGud: "Today Gud Made",
      todayRec: "Today Recovery",
      presentToday: "Labour Present Today",
      pendingEmpty: "pending empty",
      gudPerCane: "Gud / Cane",
      actionNeeded: "Action Needed Today",
      pendingTrolleysMsg: (n) => `${n} trolley(s) waiting for empty weight`,
      unmarkedWorkersMsg: (n) => `${n} worker(s) unmarked today`,
      allCaughtUp: "All caught up for today!",
      goBhatti: "Weigh Empty",
      goLabour: "Mark Attendance",
      netProfitTitle: "Season Net Profit (All Costs)",
      gudSales: "Gud Production Sales",
      buyerSales: "Buyer / Mandi Sales",
      caneCost: "Sugarcane Cost (Farmers)",
      labourCost: "Labour Wages Earned",
      expCost: "Operating Expenses",
      netProfit: "True Net Profit",
      chartTitle: "7-Day Cane, Gud & Recovery %",
      chartSub: "Cane Crushed (Qtl), Gud Produced (Qtl), and Recovery %",
    },
    labour: {
      totalWorkers: "Total Workers",
      weeklyPayroll: "Weekly Payroll",
      monthlyEligible: "Monthly Eligible",
      advancesPaid: "Advances Paid",
      prev: "Prev",
      thisWeek: "This Week",
      next: "Next",
      markAll: "Mark All Present Today",
      searchPh: "Search name / ID...",
      addBtn: "Add Labour",
      workerCol: "Worker",
      todayCol: "Today",
      weekPayCol: "Week Pay",
      monthCol: "Month",
      netCol: "Net Payable",
      open: "Open",
      empty: "No labour added yet. Click 'Add Labour' to begin.",
      noMatch: "No matching workers found.",
      days: "days",
      eligible: "Eligible",
      locked: "Locked",
      unlock: "Unlock",
      lockPaid: "Lock Paid",
      slip: "Salary Slip",
      delete: "Delete",
      rate: "Rate (₹)",
      updateRate: "Update Rate",
      recordAdv: "Record Cash Advance / Wage Payment",
      saveAdv: "Save Advance",
      noAdv: "No advances recorded.",
    },
    bhatti: {
      totalFarmers: "Total Farmers",
      totalTrolleys: "Total Trolleys",
      netCane: "Net Sugarcane",
      farmerBal: "Farmer Balance",
      weighTitle: "Live Weighbridge — New Trolley",
      pendingQueue: "Waiting for Empty Weight",
      noPending: "No trolleys waiting for empty weight.",
      addFarmer: "Add Farmer",
      logGud: "Log Gud & Bhelis",
      exportCsv: "Export CSV",
      searchPh: "Search farmer / phone...",
      pendingBtn: (n) => `Pending (${n})`,
      clear: "Clear",
      farmerCol: "Farmer",
      trolleysCol: "Trolleys",
      netCaneCol: "Net Cane",
      payableCol: "Payable",
      balCol: "Balance",
      saveTrolley: "Save Trolley",
      saveEmpty: "Save",
      gudSection: "Jaggery (गुड़) & Bheli Production (5, 10, 20 kg)",
      totalMade: "Total Gud Made",
      godownStock: "Godown Stock",
      gudSales: "Total Gud Sales",
      todayBhelis: "Today Bhelis",
      statement: "Full Statement",
      deleteFarmer: "Delete Farmer",
      recordPay: "Record Farmer Payment",
      savePay: "Save Payment",
    },
    accounts: {
      totalExp: "Total Operating Expenses",
      buyerSales: "Buyer / Mandi Sales",
      buyerUdhaar: "Total Buyer Udhaar Due",
      expTitle: "Daily Bhatti Operating Expenses",
      addExp: "Add Expense",
      buyerTitle: "Buyer / Mandi Udhaar Ledger",
      addBuyer: "Add Buyer",
    },
    settings: {
      title: "Settings & Business Profile",
      businessProfile: "Bhatti / Factory Profile (Shown on Receipts)",
      bhattiName: "Bhatti Name",
      bhattiAddress: "Address / Village",
      bhattiPhone: "Contact Phone",
      saveProfile: "Save Profile",
      theme: "Appearance Theme",
      language: "Language / भाषा",
      minDays: "Monthly Salary Eligibility (Minimum Days)",
      changePw: "Change Admin Password",
      backup: "Database Backup",
      backupBtn: "Backup DB",
    },
  },
  hi: {
    brand: "गुड़ भट्टी खाता",
    sub: "मजदूर व गन्ना हिसाब",
    nav: { overview: "डैशबोर्ड", labour: "मजदूर", bhatti: "गुड़ भट्टी", accounts: "खर्च व ग्राहक", settings: "सेटिंग्स" },
    loginTitle: "एडमिन लॉगिन",
    loginSub: "मजदूर और गुड़ भट्टी खाता देखने के लिए लॉगिन करें।",
    signIn: "लॉगिन करें",
    logout: "लॉगआउट",
    p: "उप.", h: "आधा", a: "अनु.",
    daysMap: { Mon: "सोम", Tue: "मंगल", Wed: "बुध", Thu: "गुरु", Fri: "शुक्र", Sat: "शनि", Sun: "रवि" },
    overview: {
      todayCane: "आज का गन्ना (तौल)",
      todayGud: "आज बना गुड़",
      todayRec: "आज की रिकवरी",
      presentToday: "आज उपस्थित मजदूर",
      pendingEmpty: "खाली वजन बाकी",
      gudPerCane: "गुड़ / गन्ना",
      actionNeeded: "आज के जरूरी काम",
      pendingTrolleysMsg: (n) => `${n} ट्रॉली का खाली वजन बाकी है`,
      unmarkedWorkersMsg: (n) => `${n} मजदूरों की आज हाजिरी बाकी है`,
      allCaughtUp: "आज के सभी काम पूरे हैं!",
      goBhatti: "खाली तौलें",
      goLabour: "हाजिरी लगाएं",
      netProfitTitle: "सीजन शुद्ध लाभ (सभी खर्च घटाकर)",
      gudSales: "गुड़ बिक्री (उत्पादन)",
      buyerSales: "ग्राहक / मंडी बिक्री",
      caneCost: "गन्ना खरीद (किसान)",
      labourCost: "कुल मजदूरी",
      expCost: "भट्टी संचालन खर्च",
      netProfit: "शुद्ध लाभ (Net Profit)",
      chartTitle: "7-दिन गन्ना, गुड़ और रिकवरी %",
      chartSub: "गन्ना (क्विंटल), गुड़ (क्विंटल) और रिकवरी %",
    },
    labour: {
      totalWorkers: "कुल मजदूर",
      weeklyPayroll: "साप्ताहिक वेतन",
      monthlyEligible: "मासिक पात्र",
      advancesPaid: "दिया गया एडवांस",
      prev: "पिछला",
      thisWeek: "यह सप्ताह",
      next: "अगला",
      markAll: "आज सभी उपस्थित करें",
      searchPh: "नाम / आईडी खोजें...",
      addBtn: "मजदूर जोड़ें",
      workerCol: "मजदूर",
      todayCol: "आज",
      weekPayCol: "साप्ताहिक",
      monthCol: "माह",
      netCol: "बाकी देय",
      open: "खोलें",
      empty: "अभी कोई मजदूर नहीं जोड़ा गया है।",
      noMatch: "कोई मजदूर नहीं मिला।",
      days: "दिन",
      eligible: "पात्र",
      locked: "लॉक",
      unlock: "लॉक खोलें",
      lockPaid: "लॉक करें",
      slip: "वेतन पर्ची",
      delete: "हटाएं",
      rate: "दर (₹)",
      updateRate: "दर बदलें",
      recordAdv: "एडवांस / खर्चा दर्ज करें",
      saveAdv: "एडवांस सेव करें",
      noAdv: "कोई एडवांस दर्ज नहीं है।",
    },
    bhatti: {
      totalFarmers: "कुल किसान",
      totalTrolleys: "कुल ट्रॉलियां",
      netCane: "कुल गन्ना",
      farmerBal: "किसान बकाया",
      weighTitle: "तौल कांटा — नई ट्रॉली",
      pendingQueue: "खाली वजन के लिए बाकी",
      noPending: "कोई ट्रॉली खाली वजन के लिए बाकी नहीं है।",
      addFarmer: "किसान जोड़ें",
      logGud: "गुड़ व भेली दर्ज करें",
      exportCsv: "एक्सेल / CSV",
      searchPh: "किसान / मोबाइल खोजें...",
      pendingBtn: (n) => `बाकी (${n})`,
      clear: "साफ",
      farmerCol: "किसान",
      trolleysCol: "ट्रॉली",
      netCaneCol: "शुद्ध गन्ना",
      payableCol: "कुल देय",
      balCol: "बकाया",
      saveTrolley: "ट्रॉली सेव करें",
      saveEmpty: "सेव",
      gudSection: "गुड़ व भेली उत्पादन (5, 10, 20 किग्रा)",
      totalMade: "कुल बना गुड़",
      godownStock: "गोदाम स्टॉक",
      gudSales: "कुल गुड़ बिक्री",
      todayBhelis: "आज की भेलियां",
      statement: "पूरा खाता",
      deleteFarmer: "किसान हटाएं",
      recordPay: "किसान भुगतान दर्ज करें",
      savePay: "भुगतान सेव करें",
    },
    accounts: {
      totalExp: "कुल भट्टी खर्च",
      buyerSales: "ग्राहक / मंडी बिक्री",
      buyerUdhaar: "कुल ग्राहक उधार बाकी",
      expTitle: "दैनिक भट्टी संचालन खर्च",
      addExp: "खर्च जोड़ें",
      buyerTitle: "ग्राहक / मंडी उधार खाता",
      addBuyer: "ग्राहक जोड़ें",
    },
    settings: {
      title: "सेटिंग्स और भट्टी प्रोफाइल",
      businessProfile: "भट्टी / कारखाना विवरण (पर्ची पर छपेगा)",
      bhattiName: "भट्टी का नाम",
      bhattiAddress: "पता / गांव",
      bhattiPhone: "संपर्क मोबाइल",
      saveProfile: "प्रोफाइल सेव करें",
      theme: "थीम (Light / Dark / System)",
      language: "भाषा / Language",
      minDays: "मासिक वेतन पात्रता (न्यूनतम दिन)",
      changePw: "एडमिन पासवर्ड बदलें",
      backup: "डेटाबेस बैकअप",
      backupBtn: "बैकअप डाउनलोड",
    },
  },
};
