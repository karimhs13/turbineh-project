import { UnprocessableEntityError } from '../../shared/errors';
import type { CanalEnvio } from '../../shared/communications';
import {
  ChannelNotifier,
  type INotificationChannel,
  type INotifier,
  type NotifierPipelineDeps,
} from './notifier';
import { composeNotifierPipeline } from './notifier-decorators';

/**
 * Patrón **Factory Method** (`NotifierFactory`) + Registro extensible (`NotifierFactoryRegistry`).
 * Desacopla el motor de envíos de los canales concretos cumpliendo el Principio Abierto/Cerrado.
 */

export abstract class NotifierFactory {
  abstract readonly canal: CanalEnvio;
  /** Número máximo de intentos por defecto para este canal. */
  abstract readonly defaultMaxAttempts: number;

  /** Factory Method: instancia el notificador base del canal concreto. */
  abstract createNotifier(): INotifier;

  /** Construye el pipeline decorado completo listo para despachar. */
  createDecoratedNotifier(deps: NotifierPipelineDeps): INotifier {
    const base = this.createNotifier();
    return composeNotifierPipeline(base, {
      ...deps,
      maxAttempts: deps.maxAttempts ?? this.defaultMaxAttempts,
    });
  }
}

export class EmailNotifierFactory extends NotifierFactory {
  readonly canal = 'EMAIL' as const;
  readonly defaultMaxAttempts = 3;

  constructor(private readonly emailChannel: INotificationChannel) {
    super();
  }

  createNotifier(): INotifier {
    return new ChannelNotifier(this.emailChannel);
  }
}

export class WhatsAppNotifierFactory extends NotifierFactory {
  readonly canal = 'WHATSAPP' as const;
  readonly defaultMaxAttempts = 1;

  constructor(private readonly whatsappChannel: INotificationChannel) {
    super();
  }

  createNotifier(): INotifier {
    return new ChannelNotifier(this.whatsappChannel);
  }
}

/** Registro de factorías por canal de comunicación (Principio Abierto/Cerrado). */
export class NotifierFactoryRegistry {
  private readonly factories = new Map<CanalEnvio, NotifierFactory>();

  constructor(initialFactories: readonly NotifierFactory[] = []) {
    for (const factory of initialFactories) {
      this.register(factory);
    }
  }

  register(factory: NotifierFactory): void {
    this.factories.set(factory.canal, factory);
  }

  has(canal: CanalEnvio): boolean {
    return this.factories.has(canal);
  }

  get(canal: CanalEnvio): NotifierFactory {
    const factory = this.factories.get(canal);
    if (factory === undefined) {
      throw new UnprocessableEntityError(`No hay una factoría de notificaciones registrada para el canal «${canal}».`, {
        details: { rule: 'UNSUPPORTED_NOTIFICATION_CHANNEL', canal },
      });
    }
    return factory;
  }

  listChannels(): CanalEnvio[] {
    return [...this.factories.keys()];
  }
}
