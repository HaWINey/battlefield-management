/** Styles du calendrier (react-big-calendar) façon Google Agenda — repris de calendar-view.tsx. */
export const STYLES_CALENDRIER = `
        .gcal-wrapper .rbc-calendar { font-family: inherit; }
        .gcal-wrapper .rbc-toolbar { display: none; } /* remplacée par notre Toolbar */

        /* ── Header row ── */
        .gcal-wrapper .rbc-header {
          padding: 0;
          font-weight: 500;
          color: hsl(var(--muted-foreground));
          border-bottom: 1px solid hsl(var(--border));
          background: transparent;
        }
        .gcal-wrapper .rbc-header + .rbc-header { border-left: 1px solid hsl(var(--border)); }
        .gcal-wrapper .rbc-month-view .rbc-header { padding: 8px 4px; font-size: .72rem; text-transform: uppercase; letter-spacing: .05em; }

        /* ── Month view ── */
        .gcal-wrapper .rbc-month-view { border: none; border-top: 1px solid hsl(var(--border)); }
        .gcal-wrapper .rbc-month-row + .rbc-month-row { border-top: 1px solid hsl(var(--border)); }
        .gcal-wrapper .rbc-day-bg { transition: background .15s; }
        .gcal-wrapper .rbc-day-bg:hover { background: hsl(var(--muted) / .2); }
        .gcal-wrapper .rbc-day-bg + .rbc-day-bg { border-left: 1px solid hsl(var(--border)); }
        .gcal-wrapper .rbc-off-range-bg { background: hsl(var(--muted) / .15); }
        .gcal-wrapper .rbc-date-cell { padding: 4px 8px; font-size: .8125rem; text-align: right; }
        .gcal-wrapper .rbc-date-cell.rbc-now button {
          background: hsl(var(--primary)); color: hsl(var(--primary-foreground));
          border-radius: 50%; width: 28px; height: 28px;
          display: inline-flex; align-items: center; justify-content: center; font-weight: 600;
        }
        .gcal-wrapper .rbc-today { background: hsl(var(--primary) / .05); }
        .gcal-wrapper .rbc-weekend-day { background: hsl(var(--muted) / .25); }

        /* ── Week & Day ── */
        .gcal-wrapper .rbc-time-view { border: none; border-top: 1px solid hsl(var(--border)); }
        .gcal-wrapper .rbc-time-header-content { border-left: 1px solid hsl(var(--border)); }
        .gcal-wrapper .rbc-time-content { border-top: 1px solid hsl(var(--border)); }
        .gcal-wrapper .rbc-time-content > * + * > * { border-left: 1px solid hsl(var(--border)); }
        .gcal-wrapper .rbc-timeslot-group { min-height: 56px; border-bottom: 1px solid hsl(var(--border) / .45); }
        .gcal-wrapper .rbc-time-slot { font-size: .7rem; color: hsl(var(--muted-foreground)); }
        .gcal-wrapper .rbc-time-gutter .rbc-timeslot-group { border-bottom: none; }
        .gcal-wrapper .rbc-time-gutter .rbc-time-slot { padding: 0 8px; text-align: right; }
        .gcal-wrapper .rbc-day-slot .rbc-time-slot { border-top: none; }
        .gcal-wrapper .rbc-current-time-indicator { background-color: hsl(var(--destructive)); height: 2px; }
        .gcal-wrapper .rbc-current-time-indicator::before {
          content: ''; position: absolute; left: -5px; top: -4px;
          width: 10px; height: 10px; border-radius: 50%;
          background-color: hsl(var(--destructive));
        }
        .gcal-wrapper .rbc-slot-selection {
          background: hsl(var(--primary) / .18);
          border: 1px dashed hsl(var(--primary));
          border-radius: 6px;
          color: hsl(var(--primary));
          font-size: .7rem;
        }

        /* ── Events ── */
        .gcal-wrapper .rbc-event {
          border: none; border-radius: 6px; padding: 3px 7px;
          font-size: .75rem; font-weight: 500; line-height: 1.3;
          box-shadow: 0 1px 3px rgba(0,0,0,.14);
          cursor: pointer; transition: transform .12s, box-shadow .12s, opacity .12s;
        }
        .gcal-wrapper .rbc-event:hover { transform: translateY(-1px); box-shadow: 0 3px 8px rgba(0,0,0,.2); }
        .gcal-wrapper .rbc-event.rbc-selected { box-shadow: 0 3px 10px rgba(0,0,0,.25); }
        .gcal-wrapper .rbc-event-label { font-size: .68rem; font-weight: 400; opacity: .9; }
        .gcal-wrapper .rbc-event-content { overflow: hidden; text-overflow: ellipsis; }
        .gcal-wrapper .rbc-row-segment .rbc-event { margin: 1px 2px; }
        .gcal-wrapper .rbc-addons-dnd-resizable { width: 100%; height: 100%; }
        .gcal-wrapper .rbc-addons-dnd .rbc-addons-dnd-resize-ns-anchor .rbc-addons-dnd-resize-ns-icon {
          border-color: rgba(255,255,255,.8);
        }
        .gcal-wrapper .rbc-addons-dnd-drag-preview { opacity: .75; }

        /* ── All-day ── */
        .gcal-wrapper .rbc-allday-cell { max-height: 88px; overflow-y: auto; }

        /* ── Agenda ── */
        .gcal-wrapper .rbc-agenda-view { border: none; }
        .gcal-wrapper .rbc-agenda-view table.rbc-agenda-table { border: none; }
        .gcal-wrapper .rbc-agenda-view table.rbc-agenda-table thead > tr > th {
          padding: 8px 12px; font-size: .75rem; font-weight: 600;
          text-transform: uppercase; letter-spacing: .05em;
          color: hsl(var(--muted-foreground));
          border-bottom: 2px solid hsl(var(--border));
        }
        .gcal-wrapper .rbc-agenda-view table.rbc-agenda-table tbody > tr > td {
          padding: 10px 12px; font-size: .8125rem; border-bottom: 1px solid hsl(var(--border));
        }
        .gcal-wrapper .rbc-agenda-view table.rbc-agenda-table tbody > tr:hover > td { background: hsl(var(--muted) / .3); }

        /* ── Popup « + n de plus » ── */
        .gcal-wrapper .rbc-overlay {
          border: 1px solid hsl(var(--border)); border-radius: 8px;
          box-shadow: 0 8px 24px rgba(0,0,0,.12);
          background: hsl(var(--popover)); padding: 8px; z-index: 50;
        }
        .gcal-wrapper .rbc-overlay-header {
          font-weight: 600; font-size: .8125rem; padding: 4px 8px 8px;
          border-bottom: 1px solid hsl(var(--border)); margin-bottom: 4px;
        }
        .gcal-wrapper .rbc-show-more { color: hsl(var(--primary)); font-size: .75rem; font-weight: 500; margin-top: 2px; }

        /* ── Contenu des événements (2026-11-20) ── */
        .gcal-wrapper .rbc-event { padding: 2px 6px; }
        .gcal-wrapper .ev-ligne { display: flex; align-items: flex-start; gap: 4px; min-width: 0; }
        .gcal-wrapper .ev-titre { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }
        .gcal-wrapper .ev-sous { font-size: .68rem; opacity: .9; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .gcal-wrapper .ev-ini {
          flex: none; font-size: .6rem; font-weight: 700; line-height: 1; padding: 2px 4px; border-radius: 999px;
          background: rgba(255,255,255,.92); color: #1f2937; letter-spacing: .02em;
        }
        .gcal-wrapper .rbc-event.ev-passe { opacity: .55; }
        .gcal-wrapper .ev-trajet {
          box-shadow: none; cursor: default; color: hsl(var(--foreground)) !important;
          background-image: repeating-linear-gradient(135deg, transparent 0 6px, hsl(var(--muted-foreground) / .14) 6px 12px) !important;
          border: 1px dashed hsl(var(--muted-foreground) / .45) !important;
        }
        .gcal-wrapper .ev-trajet:hover { transform: none; box-shadow: none; }
        .gcal-wrapper .ev-trajet .ev-titre { font-weight: 500; }
        .gcal-wrapper .rbc-event.ev-manque { border: 1.5px solid hsl(var(--destructive)) !important; }
        .gcal-wrapper .ev-trajet.ev-manque {
          background-image: repeating-linear-gradient(135deg, transparent 0 6px, hsl(var(--destructive) / .22) 6px 12px) !important;
          color: hsl(var(--destructive)) !important;
        }
        .gcal-wrapper .ev-trajet .rbc-event-label { display: none; }
        .gcal-wrapper .ev-ico { flex: none; width: 12px; height: 12px; margin-top: 1px; }
        .gcal-wrapper .rbc-background-event.ev-trajet {
          opacity: 1; border-radius: 6px; padding: 2px 6px; font-size: .72rem; line-height: 1.3; cursor: pointer;
        }
        /* En-têtes de la vue Semaine : numéro du jour plus coupé sous la rangée « toute la journée » (dette 2026-10). */
        .gcal-wrapper .rbc-time-header-cell { min-height: 60px; }
        .gcal-wrapper .rbc-time-header-cell .rbc-header { overflow: visible; min-height: 60px; }
`;
