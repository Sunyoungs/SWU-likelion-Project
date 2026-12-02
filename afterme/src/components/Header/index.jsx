import { NavLink } from 'react-router-dom';
import styles from './Header.module.css';
import Logo from '../../assets/images/Main_logo.svg'; 
import ProfileLogo from '../../assets/images/Main_profileLogo.svg';

const Header = () => {
  return (
    <header className={styles.header}>
      <div className={styles.logoWrapper}>
        {/* 로고: 로그인한 화면(Layout)에서만 보여서 인수인계 목록으로 보내요 ('/'는 로그인 화면) */}
        <NavLink to="/handovers" aria-label="인수인계 목록으로"><img src={Logo} alt="AfterMe" /></NavLink>
      </div>
      
      <div className={styles.profileWrapper}>
        <NavLink to="mypage"><img src={ProfileLogo} style={{ width: '80%' }} /></NavLink>
      </div>
    </header>
  );
};

export default Header;