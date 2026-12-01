import { useEffect, useMemo, useRef, useState } from "react";
import { Sheet, confirmDialog } from "../../components/ui.tsx";
import { Icon } from "../../components/Icon.tsx";
import { usePhotoUrl } from "../progress/Bilan.tsx";
import { useStore } from "../../store/store.ts";
import { ui } from "../../store/ui.ts";
import { deletePhoto, putPhoto } from "../../store/persist.ts";
import { uid } from "../../lib/id.ts";
import { compressImage } from "../../lib/device.ts";
import { MEALS, MEAL_LABEL, mealForNow } from "../../lib/nutrition.ts";
import { addDays, cap, relativeDay, todayISO } from "../../lib/date.ts";
import { fmt } from "../../lib/format.ts";
import { isConfigured, syncNow } from "../../lib/sync.ts";
import {
  dayPatch,
  NOTE_KIND_LABEL,
  noteKey,
  resultDay,
  sessionForNote,
  sessionPart,
} from "../../lib/agentNotes.ts";
import {
  editSessionDebrief,
  saveSessionDebrief,
} from "../training/debrief.ts";
import type {
  AgentNote,
  AgentNoteKind,
  AgentNoteResult,
  ISODate,
  MealId,
} from "../../lib/types.ts";

const PLACEHOLDER: Record<AgentNoteKind, string> = {
  repas:
    "Ce que la photo ne dit pas : « pâtes bolo maison, 2 tranches de pain, une bière »…",
  journee:
    "Ta journée en vrac : sommeil, forme, faim, ce que tu as mangé sans le noter, apéro, pas, douleurs…",
  seance:
    "Ta séance : sensations, douleurs, machine prise, RIR réel, ce qui a changé…",
};

/**
 * Photo de repas ou compte rendu dicté (micro du clavier de l'iPhone), pour l'agent de nuit : il l'analyse
 * pendant la nuit et sa réponse arrive sur Aujourd'hui, à appliquer d'un geste.
 */
export function NoteEditor({
  kind = "journee",
  date,
  meal,
  sessionId,
  noteId,
}: {
  kind?: AgentNoteKind;
  date?: ISODate;
  meal?: MealId;
  sessionId?: string;
  noteId?: string;
}) {
  const existing = useStore((s) =>
    noteId ? (s.agentNotes ?? []).find((n) => n.id === noteId) : undefined,
  );
  const sessions = useStore((s) => s.sessions);
  const add = useStore((s) => s.addAgentNote);
  const update = useStore((s) => s.updateAgentNote);
  const del = useStore((s) => s.deleteAgentNote);
  const configured = useStore((s) => isConfigured(s));
  const night = useStore((s) => !!s.settings.nightAgent);
  const version = useStore((s) => s.sync.scriptVersion ?? 0);
  const today = todayISO();
  const [draft, setDraft] = useState<
    Omit<AgentNote, "id" | "createdAt" | "sent">
  >(() =>
    existing
      ? {
          date: existing.date,
          kind: existing.kind,
          meal: existing.meal,
          sessionId: existing.sessionId,
          // Copie du compte rendu de la séance : la séance fait foi.
          text: existing.fromSessionNote
            ? (sessions.find((s) => s.id === existing.sessionId)?.note ??
              existing.text)
            : existing.text,
          photo: existing.photo,
        }
      : {
          date: date ?? today,
          kind,
          meal: kind === "repas" ? (meal ?? mealForNow()) : undefined,
          sessionId,
          text: "",
        },
  );
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const photoUrl = usePhotoUrl(draft.photo);
  const daySessions = useMemo(
    () =>
      sessions
        .filter((s) => s.date === draft.date)
        .sort((a, b) => b.startedAt - a.startedAt),
    [sessions, draft.date],
  );
  const target =
    draft.kind === "seance" ? sessionForNote(draft, sessions) : null;
  // Copie du compte rendu écrit sur la séance : on modifie la séance elle-même (elle fait foi).
  const mirrorOf = existing?.fromSessionNote
    ? sessions.find((s) => s.id === existing.sessionId)
    : undefined;
  // Ouvert depuis une séance : ni jour ni type à choisir.
  const sessionMode =
    !!target && (!!sessionId || existing?.kind === "seance");
  const canSave = !!draft.text.trim() || !!draft.photo || !!mirrorOf;
  const dates = [today, addDays(today, -1), addDays(today, -2)];
  // Le jour d'ouverture reste proposé, pour revenir dessus après avoir changé de jour.
  const opened = existing?.date ?? date ?? today;
  if (!dates.includes(opened)) dates.push(opened);
  if (!dates.includes(draft.date)) dates.push(draft.date);

  const pickPhoto = async (f: File) => {
    setBusy(true);
    try {
      const id = uid("ph");
      await putPhoto(id, await compressImage(f, 1600, 0.82));
      // L'ancienne photo d'une note pas encore enregistrée ne sert plus.
      if (draft.photo && draft.photo !== existing?.photo)
        void deletePhoto(draft.photo);
      setDraft((d) => ({ ...d, photo: id }));
    } catch {
      ui.toast("Photo illisible", "err");
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (mirrorOf) {
      // Vidé : « Compte rendu retiré · Annuler » (la séance fait foi, les deux agents la lisent).
      const removed = saveSessionDebrief(mirrorOf.id, draft.text.trim());
      ui.pop();
      if (!removed)
        ui.toast(
          configured && night
            ? "Compte rendu de la séance enregistré · l’agent de nuit s’en occupe"
            : "Compte rendu de la séance enregistré",
          "ok",
        );
      return;
    }
    const n = {
      ...draft,
      text: draft.text.trim(),
      meal: draft.kind === "repas" ? (draft.meal ?? mealForNow()) : undefined,
      sessionId:
        draft.kind === "seance" ? (target?.id ?? draft.sessionId) : undefined,
    };
    if (existing) {
      if (existing.photo && existing.photo !== n.photo)
        void deletePhoto(existing.photo);
      update(existing.id, n);
    } else add(n);
    ui.pop();
    ui.toast(
      !configured
        ? "Noté · relie Google Sheets pour que l’agent la reçoive"
        : night
          ? "Noté · l’agent de nuit s’en occupe"
          : "Noté · ton bilan du lundi la lira",
      "ok",
    );
    // La note part avant le reste de la synchro : le téléphone est souvent verrouillé juste après.
    if (configured) void syncNow(night ? { notesFirst: true } : { pushOnly: true });
  };

  // « Séance · … » : c'est le compte rendu de la séance elle-même (le même que sur le récap), pas un deuxième.
  // L'éditeur reste ouvert dessous : Annuler y ramène avec le texte déjà dicté.
  const editSession = (id: string) => {
    void editSessionDebrief(id, draft.text).then((r) => {
      if (r === "cancelled") return;
      ui.pop();
      if (r === "saved")
        ui.toast(
          configured
            ? "Compte rendu de la séance enregistré · l’agent de nuit s’en occupe"
            : "Compte rendu de la séance enregistré",
          "ok",
        );
    });
  };

  return (
    <Sheet
      title={draft.kind === "repas" ? "Photo du repas" : "Compte rendu"}
      closeIcon="x"
      footer={
        <>
          {existing && !mirrorOf && (
            <button
              className="btn danger"
              aria-label="Supprimer"
              onClick={async () => {
                if (
                  !(await confirmDialog({
                    title: "Supprimer cette note ?",
                    confirm: "Supprimer",
                    danger: true,
                  }))
                )
                  return;
                if (existing.photo) void deletePhoto(existing.photo);
                del(existing.id);
                ui.pop();
              }}
            >
              <Icon name="trash" size={20} />
            </button>
          )}
          <button
            className="btn block grow"
            disabled={!canSave || busy}
            onClick={save}
          >
            Enregistrer · analysé cette nuit
          </button>
        </>
      }
    >
      <div className="stack">
        {sessionMode && target ? (
          <div className="small bold">
            Séance {target.name} · {relativeDay(target.date).toLowerCase()}
          </div>
        ) : (
          <div className="chips">
            {dates.map((d) => (
              <button
                key={d}
                className={`chip ${draft.date === d ? "active" : ""}`}
                onClick={() => {
                  if (d === draft.date) return;
                  // Pas de séance ce jour-là : retour sur « Ma journée ».
                  const kind =
                    draft.kind === "seance" &&
                    !sessions.some((x) => x.date === d)
                      ? "journee"
                      : draft.kind;
                  setDraft({ ...draft, date: d, kind, sessionId: undefined });
                }}
              >
                {cap(relativeDay(d))}
              </button>
            ))}
          </div>
        )}

        {draft.kind === "repas" ? (
          <>
            <div className="chips fit">
              {MEALS.map((m) => (
                <button
                  key={m.id}
                  className={`chip ${draft.meal === m.id ? "active" : ""}`}
                  onClick={() => setDraft({ ...draft, meal: m.id })}
                >
                  {m.short}
                </button>
              ))}
            </div>
            <button
              className="photo-slot meal-photo"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
            >
              {photoUrl ? (
                <img src={photoUrl} alt="Photo du repas" />
              ) : (
                <span
                  className="stack center"
                  style={{ gap: 4, alignItems: "center" }}
                >
                  <Icon name="camera" size={24} />
                  Prendre ou choisir la photo
                </span>
              )}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void pickPhoto(f);
                e.target.value = "";
              }}
            />
            {draft.photo && (
              <button
                className="link-btn tiny"
                style={{ color: "var(--text-3)", alignSelf: "flex-start" }}
                onClick={() => setDraft({ ...draft, photo: undefined })}
              >
                Retirer la photo
              </button>
            )}
          </>
        ) : sessionMode ? null : (
          <div className="chips">
            <button
              className={`chip ${draft.kind === "journee" ? "active" : ""}`}
              onClick={() => setDraft({ ...draft, kind: "journee" })}
            >
              Ma journée
            </button>
            {daySessions.map((s) => (
              <button
                key={s.id}
                className={`chip ${draft.kind === "seance" && target?.id === s.id ? "active" : ""}`}
                onClick={() =>
                  !existing && !s.imported
                    ? editSession(s.id)
                    : setDraft({ ...draft, kind: "seance", sessionId: s.id })
                }
              >
                Séance · {s.name}
              </button>
            ))}
          </div>
        )}
        {draft.kind === "seance" && !target && (
          <div className="faint small">
            Pas de séance notée ce jour-là : tes remarques iront dans le
            ressenti du jour.
          </div>
        )}

        <textarea
          className="input note-dictate"
          value={draft.text}
          onChange={(e) => setDraft({ ...draft, text: e.target.value })}
          placeholder={PLACEHOLDER[draft.kind]}
          rows={draft.kind === "repas" ? 3 : 7}
          autoFocus={!existing && draft.kind !== "repas"}
        />
        <div className="faint small">
          <Icon
            name="zap"
            size={14}
            style={{ verticalAlign: -2, marginRight: 4 }}
          />
          {night
            ? `Dicte avec le micro du clavier · réponse demain sur Aujourd’hui${draft.kind === "seance" ? " · notes par exercice" : ""}`
            : "Dicte avec le micro du clavier · ton bilan du lundi la lira"}
        </div>
        {night && configured && version > 0 && version < 13 && (
          <div className="callout small">
            Installe le script v13 (Profil → Google Sheets) pour que l’agent de
            nuit reçoive tes notes. Elles attendent sur ton téléphone d’ici là.
          </div>
        )}
        {!configured && (
          <div className="callout small">
            Relie ton Google Sheet (Profil → Google Sheets) pour que tes agents
            reçoivent tes notes.
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** Réponses de l'agent de nuit pas encore appliquées ni ignorées, de la plus ancienne à la plus récente. */
export function useNightAnswers(): AgentNote[] {
  const notes = useStore((s) => s.agentNotes ?? []);
  const results = useStore((s) => s.agentResults ?? {});
  const vu = useStore((s) => s.agentNotesVu ?? {});
  return useMemo(
    () =>
      notes
        .filter((n) => results[n.id] && !vu[n.id])
        .sort(
          (a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt,
        ),
    [notes, results, vu],
  );
}

/** Notes qui attendent la nuit (pas encore de réponse), la plus récente d'abord. */
function useWaitingNotes(): AgentNote[] {
  const notes = useStore((s) => s.agentNotes ?? []);
  const results = useStore((s) => s.agentResults ?? {});
  const vu = useStore((s) => s.agentNotesVu ?? {});
  return useMemo(
    () =>
      notes
        .filter((n) => !results[n.id] && !vu[n.id])
        .sort((a, b) => b.createdAt - a.createdAt),
    [notes, results, vu],
  );
}

/** Les réponses de la nuit, ouvertes depuis « À valider » ; se ferme après la dernière. */
export function NightAnswersSheet() {
  const answered = useNightAnswers();
  const results = useStore((s) => s.agentResults ?? {});
  const closed = useRef(false);
  useEffect(() => {
    if (answered.length || closed.current) return;
    closed.current = true;
    ui.pop();
  }, [answered.length]);
  return (
    <Sheet title="Agent de nuit">
      <div className="stack">
        <div className="faint small">
          Analysé cette nuit · {answered.length} réponse
          {answered.length > 1 ? "s" : ""} à appliquer
        </div>
        {answered.map((n) => (
          <ResultBlock key={n.id} note={n} result={results[n.id]} />
        ))}
      </div>
    </Sheet>
  );
}

/** Sur Aujourd'hui (carte « Noter ») : les notes qui partent cette nuit, en une ligne. */
export function WaitingNotesLine() {
  const waiting = useWaitingNotes();
  const night = useStore((s) => !!s.settings.nightAgent);
  if (!night || !waiting.length) return null;
  const n = waiting.length;
  const unsent = waiting.filter((x) => x.sent !== noteKey(x)).length;
  const refused = waiting.filter((x) => x.sendError).length;
  const s = (k: number) => (k > 1 ? "s" : "");
  // Court, comme la fiche : ce qui reste sur le téléphone ne doit pas être la partie coupée.
  return (
    <button
      className="list-item"
      style={{ padding: "8px 0 0", minHeight: 44, marginTop: 10 }}
      onClick={() => ui.push(<WaitingNotesSheet />)}
    >
      <span className="grow small ellipsis">
        {n} note{s(n)} pour cette nuit
        {refused > 0 ? (
          <span className="warn"> · {refused} à revoir</span>
        ) : (
          unsent > 0 && (
            <span className="faint">
              {" "}
              · {unsent < n ? `${unsent} ` : ""}sur le tél.
            </span>
          )
        )}
      </span>
      <Icon name="chevron-right" size={16} />
    </button>
  );
}

/** Toutes les notes en attente ; chacune s'ouvre pour la modifier ou la supprimer. */
export function WaitingNotesSheet() {
  const waiting = useWaitingNotes();
  return (
    <Sheet title="Pour cette nuit">
      <div className="stack" style={{ gap: 6 }}>
        <div className="faint small">
          L’agent de nuit les analyse ; touche une note pour la modifier.
        </div>
        {waiting.map((n) => (
          <WaitingRow key={n.id} n={n} />
        ))}
        {!waiting.length && (
          <div className="faint small">Plus rien en attente.</div>
        )}
      </div>
    </Sheet>
  );
}

function WaitingRow({ n }: { n: AgentNote }) {
  const thumb = usePhotoUrl(n.photo);
  const sessionName = useStore((s) =>
    n.fromSessionNote
      ? s.sessions.find((x) => x.id === n.sessionId)?.name
      : undefined,
  );
  const what =
    n.kind === "repas"
      ? `${MEAL_LABEL[n.meal ?? "diner"]}`
      : n.fromSessionNote
        ? `Compte rendu · ${sessionName ?? "séance"}`
        : n.kind === "seance"
          ? "Séance"
          : "Journée";
  return (
    <button
      className="note-row"
      onClick={() => ui.push(<NoteEditor noteId={n.id} />)}
    >
      {thumb ? (
        <img className="food-thumb" src={thumb} alt="" />
      ) : (
        <span className="food-thumb center">
          <Icon name="note" size={16} />
        </span>
      )}
      <span className="grow" style={{ minWidth: 0 }}>
        <span className="small bold">
          {what} · {relativeDay(n.date).toLowerCase()}
        </span>
        {n.sendError ? (
          <span className="tiny warn ellipsis">⚠ {n.sendError}</span>
        ) : (
          <span className="tiny faint ellipsis">
            {n.text || "Photo seule"}
          </span>
        )}
      </span>
      <span className="tiny faint">
        {n.sent === noteKey(n)
          ? "envoyée"
          : n.sendError
            ? "pas partie"
            : "sur le tél."}
      </span>
    </button>
  );
}

/** Une réponse de l'agent : ce qu'il a compris, et ce qu'on coche avant d'appliquer. */
function ResultBlock({
  note,
  result,
}: {
  note: AgentNote;
  result: AgentNoteResult;
}) {
  const decide = useStore((s) => s.decideAgentNote);
  const daylog = useStore((s) => s.daylogs[note.date]);
  const sessions = useStore((s) => s.sessions);
  const thumb = usePhotoUrl(note.photo);
  const [foods, setFoods] = useState<boolean[]>(() =>
    result.foods.map((f) => !f.duplicate),
  );
  const [day, setDay] = useState(true);
  const [session, setSession] = useState(true);
  const [cardio, setCardio] = useState(true);
  // Sans séance ce jour-là, les notes de séance vont dans le ressenti. Pour la copie du compte rendu
  // écrit sur la séance, seulement les notes par exercice (le reste est déjà dans la séance).
  const found = result.session ? sessionForNote(note, sessions) : null;
  const part = sessionPart(result, note);
  const dayLabels = dayPatch(resultDay(result, !!found), daylog).labels;
  const target = part ? found : null;
  const picked = result.foods.filter((_, i) => foods[i]);
  const total = picked.reduce(
    (t, f) => ({
      kcal: t.kcal + f.n.kcal,
      p: t.p + f.n.protein,
      g: t.g + f.n.carbs,
      l: t.l + f.n.fat,
    }),
    { kcal: 0, p: 0, g: 0, l: 0 },
  );
  const sessionText = part
    ? [part.note, ...part.exercises.map((e) => `${e.name} : ${e.note}`)]
        .filter(Boolean)
        .join(" · ")
    : "";
  // Une ligne par exercice : on voit où chaque note va avant d'appliquer.
  const sessionLines = part
    ? [
        ...(part.note ? [{ name: "", note: part.note }] : []),
        ...part.exercises,
      ]
    : [];
  const hasAction =
    picked.length > 0 ||
    (day && dayLabels.length > 0) ||
    (session && !!target && !!sessionText) ||
    (cardio && !!result.cardio);
  const title =
    note.kind === "repas"
      ? `${MEAL_LABEL[note.meal ?? "diner"]} · ${relativeDay(note.date).toLowerCase()}`
      : `${NOTE_KIND_LABEL[note.kind]} · ${relativeDay(note.date).toLowerCase()}`;

  const apply = () => {
    const { undo, foods: n } = decide(note.id, "applique", {
      foods,
      day,
      session,
      cardio,
    });
    const parts = [
      n ? `${n} aliment${n > 1 ? "s" : ""} ajouté${n > 1 ? "s" : ""}` : "",
      day && dayLabels.length ? "ressenti complété" : "",
      session && target && sessionText ? "notes de séance" : "",
      cardio && result.cardio ? "cardio noté" : "",
    ].filter(Boolean);
    ui.undo(parts.length ? cap(parts.join(" · ")) : "Réponse lue", undo);
  };

  return (
    <div className="agent-result">
      <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
        {thumb && <img className="food-thumb" src={thumb} alt="" />}
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="small bold">{title}</div>
          {note.text && (
            // Espaces insécables fines : le « » » ne part jamais seul à la ligne.
            <div className="tiny faint ellipsis-2">
              «{"\u202f"}
              {note.text.trim()}
              {"\u202f"}»
            </div>
          )}
        </div>
      </div>
      {result.summary && (
        <div className="small" style={{ marginTop: 6 }}>
          {result.summary}
        </div>
      )}

      {result.foods.length > 0 && (
        <div className="stack" style={{ gap: 2, marginTop: 8 }}>
          {result.foods.map((f, i) => (
            <label key={i} className="pick-row">
              <input
                type="checkbox"
                checked={foods[i]}
                onChange={(e) =>
                  setFoods(
                    foods.map((v, k) => (k === i ? e.target.checked : v)),
                  )
                }
              />
              <span className="grow small">
                {f.name}{" "}
                <span className="faint">
                  · {fmt(f.grams)} g
                  {f.meal && f.meal !== note.meal
                    ? ` · ${MEAL_LABEL[f.meal].toLowerCase()}`
                    : ""}
                </span>
                {f.duplicate && (
                  <span className="badge" style={{ marginLeft: 6 }}>
                    déjà noté ?
                  </span>
                )}
              </span>
              <span className="small num">{fmt(f.n.kcal)} kcal</span>
            </label>
          ))}
          {picked.length > 0 && (
            <div className="tiny faint num" style={{ textAlign: "right" }}>
              Total {fmt(total.kcal)} kcal · P {fmt(total.p)} · G {fmt(total.g)}{" "}
              · L {fmt(total.l)} g
            </div>
          )}
        </div>
      )}
      {dayLabels.length > 0 && (
        <label className="pick-row" style={{ marginTop: 6 }}>
          <input
            type="checkbox"
            checked={day}
            onChange={(e) => setDay(e.target.checked)}
          />
          <span className="grow small">
            <span className="faint">Ressenti du jour : </span>
            {dayLabels.join(" · ")}
          </span>
        </label>
      )}
      {target && sessionText && (
        <label className="pick-row" style={{ marginTop: 6 }}>
          <input
            type="checkbox"
            checked={session}
            onChange={(e) => setSession(e.target.checked)}
          />
          <span className="grow small stack" style={{ gap: 3 }}>
            <span className="faint">Notes · {target.name}</span>
            {sessionLines.map((e, i) => (
              <span key={i}>
                {e.name && <b>{e.name} : </b>}
                {e.note}
              </span>
            ))}
          </span>
        </label>
      )}
      {result.cardio && (
        <label className="pick-row" style={{ marginTop: 6 }}>
          <input
            type="checkbox"
            checked={cardio}
            onChange={(e) => setCardio(e.target.checked)}
          />
          <span className="grow small">
            <span className="faint">Cardio : </span>
            {result.cardio.type} · {result.cardio.minutes} min
          </span>
        </label>
      )}
      <div className="row" style={{ gap: 8, marginTop: 10 }}>
        <button
          className="btn soft grow"
          onClick={() =>
            ui.undo("Réponse ignorée", decide(note.id, "ignore").undo)
          }
        >
          Ignorer
        </button>
        <button className="btn grow" onClick={apply}>
          {hasAction ? "Appliquer" : "Lu"}
        </button>
      </div>
    </div>
  );
}
