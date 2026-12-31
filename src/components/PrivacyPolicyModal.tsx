import { useState } from 'react';
import { AlertTriangle, Lock, Scale, ShieldCheck, Trash2, X } from 'lucide-react';

interface PrivacyPolicyModalProps {
  open: boolean;
  onClose: () => void;
  onClearBeyData?: () => void;
}

export function PrivacyPolicyModal({
  open,
  onClose,
  onClearBeyData,
}: PrivacyPolicyModalProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearedNote, setClearedNote] = useState(false);

  if (!open) return null;

  const handleClose = () => {
    setConfirmClear(false);
    setClearedNote(false);
    onClose();
  };

  const handleConfirmClear = () => {
    onClearBeyData?.();
    setConfirmClear(false);
    setClearedNote(true);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-policy-title"
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E5E5E0] bg-white shadow-xl dark:border-[#262930] dark:bg-[#16181D]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5E5E0] px-5 py-3.5 dark:border-[#262930]">
          <div className="flex min-w-0 items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
            <div className="min-w-0">
              <h2
                id="privacy-policy-title"
                className="truncate text-[15px] font-semibold tracking-tight text-[#141413] dark:text-[#F2F3F5]"
              >
                Política de privacidad y aviso legal
              </h2>
              <p className="truncate text-xs text-[#5A5A55] dark:text-[#9CA1AD]">
                Protección de datos, credenciales privadas y condiciones de uso
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar política de privacidad"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#5A5A55] hover:bg-[#EFEFEB] hover:text-[#141413] dark:text-[#9CA1AD] dark:hover:bg-[#1E2128] dark:hover:text-[#F2F3F5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="scrollbar-thin flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs leading-relaxed text-[#3A3A36] dark:text-[#C7CBD4]">
          <section className="space-y-1.5 rounded-xl border border-[#E5E5E0] bg-[#F7F7F5] p-4 dark:border-[#262930] dark:bg-[#0E0F12]">
            <div className="flex items-center gap-2 text-[#141413] dark:text-[#F2F3F5]">
              <Lock className="h-4 w-4 shrink-0 text-[#15803D] dark:text-[#4ADE80]" />
              <h3 className="text-sm font-semibold">
                1. Credenciales y llaves de acceso (exclusivas del creador)
              </h3>
            </div>
            <p>
              Todas las llaves de acceso a servicios de inteligencia artificial, credenciales internas y configuraciones sensibles se gestionan exclusivamente en el entorno privado del creador. Nunca se incluyen en el código público del navegador, en los archivos descargables (ZIP, HTML o configuración Android/TWA), en conversaciones ni en registros visibles.
            </p>
            <p>
              Los usuarios finales no tienen acceso para ver, consultar, copiar ni exportar ninguna llave privada ni detalle interno de infraestructura.
            </p>
          </section>

          <section className="space-y-1.5 rounded-xl border border-[#E5E5E0] bg-white p-4 dark:border-[#262930] dark:bg-[#16181D]">
            <div className="flex items-center gap-2 text-[#141413] dark:text-[#F2F3F5]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
              <h3 className="text-sm font-semibold">2. Qué datos se guardan y dónde</h3>
            </div>
            <ul className="list-disc space-y-1 pl-4">
              <li>
                <strong>En tu propio dispositivo:</strong> tus conversaciones, combos guardados de Beyblade X, registros de batallas, perfil físico y preferencias de memoria permanecen almacenados localmente en el navegador o aplicación de tu dispositivo.
              </li>
              <li>
                <strong>Almacenamiento opcional del teléfono:</strong> el uso de espacio adicional o caché del dispositivo solo se activa si tú concedes permiso expreso en el panel de Memoria.
              </li>
              <li>
                <strong>Procesamiento temporal de IA:</strong> cuando envías un mensaje, solicitas lectura por voz o actualizas la lista de piezas, el contenido necesario se envía al servidor de Nexus para generar la respuesta y se filtra automáticamente para evitar exponer datos sensibles.
              </li>
              <li>
                <strong>Sin venta ni rastreo comercial:</strong> Nexus no vende datos personales, no incluye rastreadores publicitarios de terceros ni comparte tu perfil físico con anunciantes.
              </li>
            </ul>
          </section>

          <section className="space-y-1.5 rounded-xl border border-[#E5E5E0] bg-white p-4 dark:border-[#262930] dark:bg-[#16181D]">
            <div className="flex items-center gap-2 text-[#141413] dark:text-[#F2F3F5]">
              <Scale className="h-4 w-4 shrink-0 text-[#1E40AF] dark:text-[#60A5FA]" />
              <h3 className="text-sm font-semibold">
                3. Aviso de marcas y herramientas independientes
              </h3>
            </div>
            <p>
              <strong>Beyblade</strong>, <strong>Beyblade X</strong>, <strong>Beybattle Pass</strong> y los nombres oficiales de sus piezas son marcas registradas pertenecientes a sus respectivos propietarios (Takara Tomy, Hasbro y licenciatarios autorizados). Nexus es un proyecto independiente de apoyo y entrenamiento no afiliado, no patrocinado ni respaldado oficialmente por dichas compañías.
            </p>
            <p>
              Dado que el protocolo Bluetooth del Battle Pass y la aplicación oficial son cerrados y propietarios, Nexus no elude protecciones ni extrae datos privados sin permiso: únicamente ofrece registro manual, importación voluntaria de tus propios datos (CSV, JSON o texto) y un escáner experimental de navegador cuando el hardware lo permite.
            </p>
            <p>
              Las estadísticas marcadas como <strong>En proceso</strong> indican que aún no existe confirmación oficial verificada dentro de la aplicación; los comportamientos de la comunidad representan observaciones prácticas aportadas por jugadores y pruebas.
            </p>
          </section>

          <section className="space-y-1.5 rounded-xl border border-[#D97706]/35 bg-[#FFFBEB] p-4 text-[#92400E] dark:border-[#F59E0B]/30 dark:bg-[#451A03]/40 dark:text-[#FCD34D]">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <h3 className="text-sm font-semibold">
                4. Aviso de seguridad en entrenamiento físico
              </h3>
            </div>
            <p>
              Las rutinas, ejercicios y recomendaciones generadas por el entrenador físico de IA tienen fines exclusivamente informativos y educativos. No constituyen diagnóstico médico, fisioterapia ni prescripción deportiva profesional. Detén cualquier ejercicio si sientes dolor, mareo o molestia articular, y consulta con un médico o entrenador certificado antes de iniciar un programa intenso (especialmente en caso de lesiones previas o si eres menor de edad).
            </p>
          </section>

          <section className="space-y-2 rounded-xl border border-[#E5E5E0] bg-white p-4 dark:border-[#262930] dark:bg-[#16181D]">
            <h3 className="text-sm font-semibold text-[#141413] dark:text-[#F2F3F5]">
              5. Control de tus datos locales
            </h3>
            <p>
              Puedes eliminar tus datos locales en cualquier momento desde el navegador o usando la opción de abajo para limpiar los registros guardados de la sección Beyblade X.
            </p>

            {clearedNote && (
              <p
                role="status"
                className="rounded-lg border border-[#15803D]/30 bg-[#F0FDF4] px-3 py-2 text-[11.5px] font-medium text-[#166534] dark:border-[#4ADE80]/30 dark:bg-[#052E16]/40 dark:text-[#86EFAC]"
              >
                Se han borrado tus combos, batallas, perfil físico y chats locales de Beyblade X.
              </p>
            )}

            {onClearBeyData && (
              <div className="pt-1">
                {!confirmClear ? (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClear(true);
                      setClearedNote(false);
                    }}
                    className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#B91C1C] transition-colors hover:bg-[#FEF2F2] whitespace-nowrap dark:border-[#262930] dark:text-[#F87171] dark:hover:bg-[#450A0A]/40"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Borrar datos locales de Beyblade X</span>
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11.5px] font-medium text-[#991B1B] dark:text-[#FCA5A5]">
                      ¿Confirmas borrar tus combos, batallas, perfil y chats de Beyblade X?
                    </span>
                    <button
                      type="button"
                      onClick={handleConfirmClear}
                      className="inline-flex h-8 items-center rounded-lg bg-[#B91C1C] px-3 text-xs font-medium text-white hover:bg-[#991B1B] whitespace-nowrap"
                    >
                      Sí, borrar ahora
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="inline-flex h-8 items-center rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#141413] hover:bg-[#EFEFEB] whitespace-nowrap dark:border-[#262930] dark:text-[#F2F3F5] dark:hover:bg-[#1E2128]"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          <p className="text-[11px] text-[#6B6B65] dark:text-[#888E9B]">
            Última revisión: 2026 · Si decides publicar esta aplicación públicamente, te recomendamos revisar estas condiciones conforme a la normativa local aplicable a tu país o región.
          </p>
        </div>
      </div>
    </div>
  );
}
