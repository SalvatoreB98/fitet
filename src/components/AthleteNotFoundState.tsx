import React from 'react';
import { AthleteHomonymCandidate } from '../types/fitet';
import { AthleteAvatar } from './AthleteAvatar';

interface AthleteHomonymListProps {
  candidates: AthleteHomonymCandidate[];
  onSelect: (candidate: AthleteHomonymCandidate) => void;
}

export const AthleteHomonymList: React.FC<AthleteHomonymListProps> = ({
  candidates,
  onSelect,
}) => {
  if (!candidates || candidates.length === 0) return null;

  return (
    <div className="athlete-homonym-list" role="list">
      {candidates.map((cand) => (
        <button
          key={cand.id}
          type="button"
          className="athlete-homonym-card"
          onClick={() => onSelect(cand)}
          role="listitem"
        >
          <AthleteAvatar
            atletaId={cand.id}
            nome={cand.nome}
            size={44}
            className="athlete-homonym-avatar"
          />
          <div className="athlete-homonym-info">
            <div className="athlete-homonym-name-row">
              <span className="athlete-homonym-name">{cand.nome}</span>
              <span className="athlete-homonym-id">#{cand.id}</span>
            </div>
            <div className="athlete-homonym-meta">
              {cand.societa && (
                <span className="athlete-homonym-pill athlete-homonym-pill--club" title={cand.societa}>
                  <i className="bi bi-shield-shaded"></i>
                  <span>{cand.societa}</span>
                </span>
              )}
              {cand.regione && (
                <span className="athlete-homonym-pill">
                  <i className="bi bi-geo-alt-fill"></i>
                  <span>{cand.regione}</span>
                </span>
              )}
              {cand.dataNascita && (
                <span className="athlete-homonym-pill">
                  <i className="bi bi-calendar3"></i>
                  <span>{cand.dataNascita}</span>
                </span>
              )}
              {typeof cand.punti === 'number' && cand.punti > 0 && (
                <span className="athlete-homonym-pill athlete-homonym-pill--points">
                  <i className="bi bi-trophy-fill"></i>
                  <span>{cand.punti.toLocaleString('it-IT')} pt</span>
                </span>
              )}
              {cand.categoria && (
                <span className="athlete-homonym-pill">
                  <span>{cand.categoria}</span>
                </span>
              )}
            </div>
          </div>
          <i className="bi bi-chevron-right athlete-homonym-chevron" aria-hidden="true"></i>
        </button>
      ))}
    </div>
  );
};

interface AthleteHomonymPickerProps {
  query: string;
  candidates: AthleteHomonymCandidate[];
  onSelect: (candidate: AthleteHomonymCandidate) => void;
  onClose: () => void;
}

export const AthleteHomonymPicker: React.FC<AthleteHomonymPickerProps> = ({
  query,
  candidates,
  onSelect,
  onClose,
}) => {
  return (
    <div className="athlete-homonym-picker" role="region" aria-label={`Selezione omonimi per ${query}`}>
      <div className="athlete-homonym-picker-header">
        <span className="athlete-homonym-picker-badge">
          <i className="bi bi-people-fill"></i>
          <span>{candidates.length} omonimi attivi</span>
        </span>
        <h3 className="athlete-not-found-title">Seleziona l&apos;atleta</h3>
        <p className="athlete-not-found-subtitle">
          Sul portale FITeT esistono più atleti attivi con il nominativo <strong>{query}</strong>. Scegli quello corretto:
        </p>
      </div>

      <AthleteHomonymList candidates={candidates} onSelect={onSelect} />

      <div className="athlete-not-found-actions" style={{ marginTop: 18 }}>
        <button
          type="button"
          className="athlete-not-found-btn-secondary"
          onClick={onClose}
        >
          <i className="bi bi-x-lg"></i>
          <span>Chiudi</span>
        </button>
      </div>
    </div>
  );
};

interface AthleteNotFoundStateProps {
  atletaId?: string;
  queryName?: string;
  homonyms?: AthleteHomonymCandidate[];
  onSelectHomonym?: (candidate: AthleteHomonymCandidate) => void;
  onClose: () => void;
  onRetry?: () => void;
  retrying?: boolean;
}

export const AthleteNotFoundState: React.FC<AthleteNotFoundStateProps> = ({
  atletaId,
  queryName,
  homonyms = [],
  onSelectHomonym,
  onClose,
  onRetry,
  retrying = false,
}) => {
  const cleanId = (atletaId || '').trim();
  const isNumericId = /^\d+$/.test(cleanId);
  const hasHomonyms = homonyms.length > 0 && Boolean(onSelectHomonym);

  return (
    <div
      className={`athlete-not-found-box ${hasHomonyms ? 'has-homonyms' : ''}`}
      role="status"
      aria-live="polite"
    >
      <div className="athlete-not-found-emblem" aria-hidden="true">
        <img src="/icon.png" alt="" className="athlete-not-found-logo" />
        <span className="athlete-not-found-badge">
          <i className={`bi ${hasHomonyms ? 'bi-people-fill' : 'bi-question-lg'}`}></i>
        </span>
      </div>

      {cleanId && (
        <span className="athlete-not-found-id-pill">
          {isNumericId ? `ID #${cleanId}` : cleanId}
        </span>
      )}

      <h3 className="athlete-not-found-title">
        {hasHomonyms ? 'Profilo non attivo in classifica' : 'Atleta non trovato'}
      </h3>

      <p className="athlete-not-found-subtitle">
        {hasHomonyms
          ? `Non è presente una scheda attiva per questo codice, ma abbiamo trovato ${
              homonyms.length === 1 ? 'un omonimo attivo' : `${homonyms.length} omonimi attivi`
            }${queryName ? ` per "${queryName}"` : ''}:`
          : 'Palla fuori dal tavolo! Non abbiamo trovato nessuna scheda attiva sul portale FITeT per questo codice.'}
      </p>

      {hasHomonyms && onSelectHomonym ? (
        <div className="athlete-not-found-homonyms">
          <AthleteHomonymList candidates={homonyms} onSelect={onSelectHomonym} />
        </div>
      ) : (
        <p className="athlete-not-found-hint">
          L&apos;ID potrebbe essere errato, appartenere a un atleta non più tesserato oppure non essere ancora presente in classifica.
        </p>
      )}

      <div className="athlete-not-found-actions">
        <button
          type="button"
          className="athlete-not-found-btn-primary"
          onClick={onClose}
        >
          <i className="bi bi-x-lg"></i>
          <span>Chiudi</span>
        </button>

        {onRetry && (
          <button
            type="button"
            className="athlete-not-found-btn-secondary"
            onClick={onRetry}
            disabled={retrying}
          >
            <i className={`bi bi-arrow-clockwise ${retrying ? 'spin-icon' : ''}`}></i>
            <span>{retrying ? 'Verifica...' : 'Riprova'}</span>
          </button>
        )}
      </div>
    </div>
  );
};
