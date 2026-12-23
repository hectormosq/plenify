import classes from "./loader.module.css"

export default function Loader({ size = '40px' }) {
  return (
    <div className={classes.frame} style={{ width: size, height: size }}>
    <div className={classes.loader}></div>
  </div>
  );
}
