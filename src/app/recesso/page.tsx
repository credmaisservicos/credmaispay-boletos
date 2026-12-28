import styles from "./recesso.module.css";

export const metadata = {
  title: "Festa de fim de ano | CredCompras",
  description: "A equipe CredMaisPay deseja a você uma virada de ano cheia de alegria e conquistas. Feliz 2027!",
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
        <div className={styles.eyebrow}><span aria-hidden="true" /> FESTA DE FIM DE ANO</div>
        <h1 id="recesso-title">Que 2027<br />venha brilhando.</h1>
        <p className={styles.message}>Obrigado por fazer parte de 2026. Que o novo ano traga bons encontros e grandes conquistas.</p>
        <div className={styles.rule} />
        <p className={styles.greeting}>Um brinde a você e à sua família.</p>
        <p className={styles.newYear}>Feliz Ano Novo <span aria-hidden="true">✦</span></p>
        <p className={styles.signature}>Com carinho, equipe CredMaisPay</p>
      </section>
      <p className={styles.footer}>Obrigado por estar com a gente em mais um ano.</p>
    </main>
  );
}
