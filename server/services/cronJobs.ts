import { getLatestIdClass } from './rankingClassService';
import { cacheService } from './cacheService';
import { clearSupabaseUpstreamCache } from './fitetClient';
import { bumpAppCacheVersion } from './cacheVersionService';
import {
    notifyRankingChangeIfNeeded,
    type RankingChangeResult,
} from './pushService';
import {
    checkChampionshipsAndNotify,
    checkMatchdayAndNotify,
    type CheckChampionshipsOptions,
    type CheckChampionshipsResult,
    type CheckMatchdayOptions,
    type CheckMatchdayResult,
} from './campionatoNotificationService';
import {
    checkNewTorneiAndNotify,
    type CheckNewTorneiOptions,
    type CheckNewTorneiResult,
} from './torneiNotificationService';
import { youtubeSyncService } from './youtubeSyncService';
import {
    torneoRegistrationsService,
    type SyncRegistrationsResult,
} from './torneoRegistrationsService';

/**
 * Runner condivisi tra lo scheduler node-cron e le route HTTP /api/push/*.
 *
 * Invocano direttamente la logica dei service, senza passare da fetch HTTP
 * verso il server locale: nessun overhead di rete, nessun problema di porta/SSL.
 */

export interface RankingCheckResult {
    idClass: number;
    ranking: RankingChangeResult;
    championships: CheckChampionshipsResult | null;
    matchday: CheckMatchdayResult | null;
}

export type VideoSyncResult = Awaited<ReturnType<typeof youtubeSyncService.syncAllChannels>>;

/**
 * Rileva l'ID_CLASS corrente e verifica in parallelo ranking, campionati seguiti
 * e matchday (stessa logica del vecchio cron /api/push/check-ranking).
 */
export async function runRankingCheck(): Promise<RankingCheckResult> {
    const idClass = await getLatestIdClass(true, false);
    const [ranking, championshipsResult, matchdayResult] = await Promise.all([
        notifyRankingChangeIfNeeded(idClass),
        checkChampionshipsAndNotify().catch((err) => {
            console.warn('[CronJobs] Errore controllo campionati durante check-ranking:', err);
            return null;
        }),
        checkMatchdayAndNotify().catch((err) => {
            console.warn('[CronJobs] Errore controllo matchday durante check-ranking:', err);
            return null;
        }),
    ]);

    // Se è uscita una nuova classifica FITeT (cambio ID_CLASS), svuota automaticamente
    // tutte le cache server/Supabase e aggiorna il flag per i client.
    if (ranking?.changed) {
        try {
            cacheService.clear();
            await Promise.all([
                clearSupabaseUpstreamCache(),
                bumpAppCacheVersion(`Nuova classifica FITeT ID_CLASS ${idClass}`),
            ]);
            console.log(`🧹 [CronJobs] Nuova classifica ID_CLASS=${idClass}: cache globale invalidata.`);
        } catch (err) {
            console.warn('[CronJobs] Errore invalidazione cache al cambio classifica:', err);
        }
    }

    return {
        idClass,
        ranking,
        championships: championshipsResult,
        matchday: matchdayResult,
    };
}

export async function runChampionshipsCheck(
    options: CheckChampionshipsOptions = {}
): Promise<CheckChampionshipsResult> {
    return checkChampionshipsAndNotify(options);
}

export async function runMatchdayCheck(
    options: CheckMatchdayOptions = {}
): Promise<CheckMatchdayResult> {
    return checkMatchdayAndNotify(options);
}

export async function runTorneiCheck(
    options: CheckNewTorneiOptions = {}
): Promise<CheckNewTorneiResult> {
    return checkNewTorneiAndNotify(options);
}

export async function runVideoSync(): Promise<VideoSyncResult> {
    return youtubeSyncService.syncAllChannels();
}

export async function runTorneiRegistrationsSync(): Promise<SyncRegistrationsResult> {
    return torneoRegistrationsService.syncUpcomingRegistrations();
}
