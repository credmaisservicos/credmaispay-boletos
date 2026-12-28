import styles from "./recesso.module.css";

export const metadata = {
  title: "Sistema em manutenção | CredCompras",
  description: "A plataforma está em manutenção de fim de ano e será reaberta em 2 de janeiro de 2027.",
  robots: { index: false, follow: false },
};

const fireworks = [styles.burstGold, styles.burstBlue, styles.burstGreen];
const rays = "M60 11v28 M60 81v28 M11 60h28 M81 60h28 M25 25l20 20 M75 75l20 20 M95 25L75 45 M45 75L25 95";
const sparks = [[60, 8], [60, 112], [8, 60], [112, 60], [21, 21], [99, 21], [99, 99], [21, 99]] as const;

export default function RecessoPage() {
  return (
    <main className={styles.page}>
      <div className={styles.fireworks} aria-hidden="true">
        {fireworks.map((color) => (
          <svg key={color} className={`${styles.burst} ${color}`} viewBox="0 0 120 120">
            <path d={rays} />
            {sparks.map(([cx, cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="2.5" />)}
            <circle className={styles.core} cx="60" cy="60" r="4" />
          </svg>
        ))}
      </div>
      <section className={styles.card} aria-labelledby="recesso-title">
        <div className={styles.brand}><span className={styles.brandMark}>C</span> CredCompras</div>
        <p className={styles.status} role="status"><span aria-hidden="true" /> SISTEMA EM MANUTENÇÃO</p>
        <div className={styles.eyebrow}><span aria-hidden="true" /> FESTA DE FIM DE ANO</div>
        <div className={styles.yearTransition} aria-label="De 2026 para 2027">
          <span className={styles.yearFrom} aria-hidden="true">2026</span>
          <span className={styles.yearArrow} aria-hidden="true">→</span>
          <span className={styles.yearTo} aria-hidden="true">2027</span>
        </div>
        <h1 id="recesso-title">Estamos preparando<br />a virada do ano.</h1>
        <p className={styles.message}>O acesso de lojas, clientes e demais usuários será retomado em 2 de janeiro de 2027, às 00h (horário de Brasília).</p>
        <div className={styles.rule} />
        <p className={styles.greeting}>Que o novo ano traga bons encontros e grandes conquistas.</p>
        <p className={styles.newYear}>Feliz Ano Novo <span aria-hidden="true">✦</span></p>
        <p className={styles.signature}>Com carinho, equipe CredMaisPay</p>
      </section>
      <p className={styles.footer}>Agradecemos a compreensão.</p>
    </main>
  );
}
