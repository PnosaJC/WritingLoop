const STORAGE_KEY = "ielts-writing-tracker-completed";

const state = {
  groups: [],
  completedMap: loadCompletedMap(),
  searchText: "",
  completedOnly: false
};

const elements = {
  totalQuestions: document.getElementById("totalQuestions"),
  completedQuestions: document.getElementById("completedQuestions"),
  progressFill: document.getElementById("progressFill"),
  progressBarTrack: document.getElementById("progressBarTrack"),
  progressPercent: document.getElementById("progressPercent"),
  questionSearch: document.getElementById("questionSearch"),
  completedOnly: document.getElementById("completedOnly"),
  questionList: document.getElementById("questionList"),
  statusMessage: document.getElementById("statusMessage")
};

initialize();

async function initialize() {
  bindUIEvents();
  await loadQuestions();
  render();
}

function bindUIEvents() {
  elements.questionSearch.addEventListener("input", (event) => {
    state.searchText = event.target.value.trim().toLowerCase();
    render();
  });

  elements.completedOnly.addEventListener("change", (event) => {
    state.completedOnly = event.target.checked;
    render();
  });

  elements.questionList.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) {
      return;
    }

    const groupKey = button.dataset.groupKey;
    const action = button.dataset.action;
    const group = state.groups.find((item) => item.key === groupKey);

    if (!group) {
      return;
    }

    if (action === "toggle-complete") {
      const currentlyCompleted = Boolean(state.completedMap[groupKey]);
      if (currentlyCompleted) {
        delete state.completedMap[groupKey];
      } else {
        state.completedMap[groupKey] = true;
      }
      saveCompletedMap();
    }

    if (action === "toggle-answer") {
      group.answerVisible = !group.answerVisible;
    }

    if (action === "prev-answer" && group.answerVisible) {
      group.answerIndex = Math.max(0, group.answerIndex - 1);
    }

    if (action === "next-answer" && group.answerVisible) {
      group.answerIndex = Math.min(group.answers.length - 1, group.answerIndex + 1);
    }

    render();
  });
}

async function loadQuestions() {
  try {
    const response = await fetch("data.json", { cache: "no-store" });
    if (!response.ok) {
      throw new Error("Could not load data.json");
    }

    const payload = await response.json();
    const entries = Array.isArray(payload.qa) ? payload.qa : [];

    state.groups = buildGroupedQuestions(entries);
    showStatus("");
  } catch (error) {
    state.groups = [];
    showStatus("Unable to load question data. Please make sure data.json exists and is valid JSON.");
  }
}

function buildGroupedQuestions(entries) {
  const groups = [];

  entries.forEach((entry, index) => {
    if (!entry || typeof entry.question !== "string" || typeof entry.answer !== "string") {
      return;
    }

    const question = normalizeWhitespace(entry.question);
    const answer = entry.answer.trim();

    if (!question || !answer) {
      return;
    }

    const existingGroup = groups.find((group) => questionsMatch(question, group.canonicalQuestion));

    if (!existingGroup) {
      groups.push({
        canonicalQuestion: question,
        variants: [question],
        answers: [answer],
        sources: [index + 1]
      });
      return;
    }

    existingGroup.sources.push(index + 1);

    if (!existingGroup.variants.includes(question)) {
      existingGroup.variants.push(question);
    }

    if (!existingGroup.answers.some((existingAnswer) => normalizeWhitespace(existingAnswer) === normalizeWhitespace(answer))) {
      existingGroup.answers.push(answer);
    }

    const currentCanonical = existingGroup.canonicalQuestion;
    const shorter = question.length < currentCanonical.length ? question : currentCanonical;
    const longer = question.length < currentCanonical.length ? currentCanonical : question;

    if (shorter.length >= 60 && longer.toLowerCase().includes(shorter.toLowerCase())) {
      existingGroup.canonicalQuestion = shorter;
    }
  });

  return groups.map((group, index) => ({
    ...group,
    number: index + 1,
    key: hashText(group.canonicalQuestion),
    answerIndex: 0,
    answerVisible: false
  }));
}

function questionsMatch(firstQuestion, secondQuestion) {
  const a = normalizeQuestionForCompare(firstQuestion);
  const b = normalizeQuestionForCompare(secondQuestion);

  if (!a || !b) {
    return false;
  }

  if (a === b) {
    return true;
  }

  const longer = a.length >= b.length ? a : b;
  const shorter = a.length >= b.length ? b : a;

  if (shorter.length >= 60 && longer.includes(shorter)) {
    return true;
  }

  const firstTokens = toKeywordSet(a);
  const secondTokens = toKeywordSet(b);

  if (!firstTokens.size || !secondTokens.size) {
    return false;
  }

  let overlap = 0;
  firstTokens.forEach((token) => {
    if (secondTokens.has(token)) {
      overlap += 1;
    }
  });

  const overlapScore = overlap / Math.min(firstTokens.size, secondTokens.size);
  return overlapScore >= 0.88;
}

function toKeywordSet(text) {
  const stopWords = new Set([
    "that", "this", "from", "they", "them", "their", "there", "what", "when", "where", "which", "while", "would", "should", "could", "about", "because", "other", "those", "these", "have", "with", "more", "some", "people", "countries", "country", "opinion", "discuss", "views", "agree", "disagree"
  ]);

  const tokens = text
    .split(" ")
    .map((token) => token.trim())
    .filter((token) => token.length >= 4 && !stopWords.has(token));

  return new Set(tokens);
}

function render() {
  const visibleGroups = getVisibleGroups();

  elements.questionList.innerHTML = "";

  if (!state.groups.length) {
    updateStats();
    return;
  }

  if (!visibleGroups.length) {
    const emptyMessage = document.createElement("p");
    emptyMessage.className = "status-message";
    emptyMessage.textContent = "No questions match your current filters.";
    elements.questionList.appendChild(emptyMessage);
    updateStats();
    return;
  }

  const fragment = document.createDocumentFragment();
  visibleGroups.forEach((group) => {
    fragment.appendChild(createQuestionCard(group));
  });

  elements.questionList.appendChild(fragment);
  updateStats();
}

function getVisibleGroups() {
  return state.groups.filter((group) => {
    const matchesSearch = !state.searchText || group.canonicalQuestion.toLowerCase().includes(state.searchText);
    const isCompleted = Boolean(state.completedMap[group.key]);
    const matchesCompletionFilter = !state.completedOnly || isCompleted;

    return matchesSearch && matchesCompletionFilter;
  });
}

function createQuestionCard(group) {
  const card = document.createElement("article");
  card.className = "question-card";

  const completed = Boolean(state.completedMap[group.key]);
  if (completed) {
    card.classList.add("is-completed");
  }

  const head = document.createElement("div");
  head.className = "card-head";

  const indexLabel = document.createElement("p");
  indexLabel.className = "question-index";
  indexLabel.textContent = "Question " + group.number;

  const questionText = document.createElement("h2");
  questionText.className = "question-text";
  questionText.textContent = group.canonicalQuestion;

  const meta = document.createElement("p");
  meta.className = "question-meta";
  const answerLabel = group.answers.length === 1 ? "1 model answer" : group.answers.length + " model answers";
  const mergedLabel = group.variants.length > 1 ? " | merged from similar duplicates" : "";
  meta.textContent = answerLabel + mergedLabel;

  head.appendChild(indexLabel);
  head.appendChild(questionText);
  head.appendChild(meta);

  const actions = document.createElement("div");
  actions.className = "card-actions";

  const completeButton = document.createElement("button");
  completeButton.className = "btn btn-complete";
  completeButton.type = "button";
  completeButton.dataset.action = "toggle-complete";
  completeButton.dataset.groupKey = group.key;
  completeButton.textContent = completed ? "Completed" : "Mark Complete";

  const answerButton = document.createElement("button");
  answerButton.className = "btn btn-answer";
  answerButton.type = "button";
  answerButton.dataset.action = "toggle-answer";
  answerButton.dataset.groupKey = group.key;
  answerButton.textContent = group.answerVisible ? "Hide Model Answer" : "Show Model Answer";

  actions.appendChild(completeButton);
  actions.appendChild(answerButton);

  if (group.answers.length > 1) {
    const answerControls = document.createElement("div");
    answerControls.className = "answer-controls";

    const prevButton = document.createElement("button");
    prevButton.className = "btn btn-nav";
    prevButton.type = "button";
    prevButton.dataset.action = "prev-answer";
    prevButton.dataset.groupKey = group.key;
    prevButton.textContent = "Previous";
    prevButton.disabled = !group.answerVisible || group.answerIndex === 0;

    const countLabel = document.createElement("span");
    countLabel.className = "answer-count";
    countLabel.textContent = "Answer " + (group.answerIndex + 1) + " of " + group.answers.length;

    const nextButton = document.createElement("button");
    nextButton.className = "btn btn-nav";
    nextButton.type = "button";
    nextButton.dataset.action = "next-answer";
    nextButton.dataset.groupKey = group.key;
    nextButton.textContent = "Next";
    nextButton.disabled = !group.answerVisible || group.answerIndex === group.answers.length - 1;

    answerControls.appendChild(prevButton);
    answerControls.appendChild(countLabel);
    answerControls.appendChild(nextButton);
    actions.appendChild(answerControls);
  }

  card.appendChild(head);
  card.appendChild(actions);

  if (group.answerVisible) {
    const answerPanel = document.createElement("section");
    answerPanel.className = "answer-panel";

    const answerText = document.createElement("pre");
    answerText.textContent = group.answers[group.answerIndex];

    answerPanel.appendChild(answerText);
    card.appendChild(answerPanel);
  }

  return card;
}

function updateStats() {
  const total = state.groups.length;
  const completed = state.groups.filter((group) => state.completedMap[group.key]).length;
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;

  elements.totalQuestions.textContent = String(total);
  elements.completedQuestions.textContent = String(completed);
  elements.progressPercent.textContent = percent + "%";
  elements.progressFill.style.width = percent + "%";
  elements.progressBarTrack.setAttribute("aria-valuenow", String(percent));
}

function loadCompletedMap() {
  try {
    const rawValue = localStorage.getItem(STORAGE_KEY);
    if (!rawValue) {
      return {};
    }

    const parsedValue = JSON.parse(rawValue);
    return parsedValue && typeof parsedValue === "object" ? parsedValue : {};
  } catch (error) {
    return {};
  }
}

function saveCompletedMap() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.completedMap));
}

function normalizeWhitespace(text) {
  return String(text).replace(/\s+/g, " ").trim();
}

function normalizeQuestionForCompare(text) {
  return normalizeWhitespace(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hashText(text) {
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 33) ^ text.charCodeAt(index);
  }
  return "q-" + (hash >>> 0).toString(36);
}

function showStatus(message) {
  if (!message) {
    elements.statusMessage.hidden = true;
    elements.statusMessage.textContent = "";
    return;
  }

  elements.statusMessage.hidden = false;
  elements.statusMessage.textContent = message;
}
